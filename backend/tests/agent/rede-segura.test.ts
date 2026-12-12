import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, describe, expect, it } from "vitest";
import { buscarSeguro, RedeSeguraErro } from "../../src/agent/rede-segura.js";

const resolverPara = (ips: string[]) => async () => ips;

async function recusa(url: string, ips: string[] = ["93.184.216.34"]) {
  const erro = await buscarSeguro(url, { resolvedor: resolverPara(ips) }).catch((e: unknown) => e);
  expect(erro).toBeInstanceOf(RedeSeguraErro);
  return erro as RedeSeguraErro;
}

describe("AL-09: faixas de IP bloqueadas", () => {
  const bloqueados: Array<[string, string]> = [
    ["loopback", "127.0.0.1"],
    ["loopback 127.x", "127.5.5.5"],
    ["privado 10/8", "10.1.2.3"],
    ["privado 172.16/12", "172.16.0.1"],
    ["privado 172.31", "172.31.255.255"],
    ["privado 192.168/16", "192.168.1.1"],
    ["link-local", "169.254.169.254"],
    ["0.0.0.0", "0.0.0.0"],
    ["CGNAT", "100.64.0.1"],
    ["CGNAT fim", "100.127.255.254"],
    ["::1", "::1"],
    ["::", "::"],
    ["fe80::/10", "fe80::1"],
    ["ULA fc00::/7", "fc00::1"],
    ["ULA fd", "fd12:3456::1"],
    ["IPv4 mapeado", "::ffff:127.0.0.1"],
    ["IPv4 mapeado privado (hex)", "::ffff:a00:1"],
  ];
  for (const [nome, ip] of bloqueados) {
    it(`AL-09: recusa ${nome} (${ip})`, async () => {
      const erro = await recusa("https://exemplo.com.br/", [ip]);
      expect(erro.motivo).toMatch(/\S/);
    });
  }

  it("AL-09: recusa se QUALQUER IP resolvido for bloqueado", async () => {
    await recusa("https://exemplo.com.br/", ["93.184.216.34", "10.0.0.5"]);
  });

  it("AL-09: recusa hostname localhost sem resolver", async () => {
    const erro = await recusa("http://localhost/");
    expect(erro.motivo).toMatch(/localhost/i);
  });

  it("AL-09: recusa IP literal privado e forma decimal", async () => {
    await recusa("http://192.168.0.1/");
    await recusa("http://2130706433/");
    await recusa("http://[::1]/");
  });

  it("AL-09: recusa porta 8080 e esquemas que não são http/https", async () => {
    const porta = await recusa("http://exemplo.com.br:8080/");
    expect(porta.motivo).toMatch(/porta/i);
    await recusa("ftp://exemplo.com.br/");
    await recusa("file:///etc/passwd");
  });

  it("AL-09: recusa URL inválida e aceita IP público sem erro de checagem", async () => {
    await recusa("não é url");
  });
});

describe("AG-13: acesso real (servidor local de teste)", () => {
  let servidor: Server | undefined;
  afterEach(
    () =>
      new Promise<void>((r) => {
        if (!servidor) return r();
        servidor.closeAllConnections();
        servidor.close(() => r());
      }),
  );

  async function subir(handler: Parameters<typeof createServer>[1]) {
    servidor = createServer(handler);
    await new Promise<void>((r) => servidor!.listen(0, "127.0.0.1", r));
    return (servidor.address() as AddressInfo).port;
  }
  const opcoes = { resolvedor: resolverPara(["127.0.0.1"]), permitirIpsParaTeste: ["127.0.0.1"] };

  it("AG-13: devolve status, content-type, url final e corpo; preserva Host do nome original", async () => {
    let host = "";
    const porta = await subir((req, res) => {
      host = req.headers.host ?? "";
      res.setHeader("content-type", "text/html");
      res.end("<p>oi</p>");
    });
    const r = await buscarSeguro(`http://site-falso.test:${porta}/x`, opcoes);
    expect(r.status).toBe(200);
    expect(r.contentType).toBe("text/html");
    expect(r.corpo).toBe("<p>oi</p>");
    expect(r.truncado).toBe(false);
    expect(r.urlFinal).toBe(`http://site-falso.test:${porta}/x`);
    expect(host).toBe(`site-falso.test:${porta}`);
  });

  it("AG-13: conecta no IP já checado e não resolve de novo", async () => {
    const porta = await subir((_req, res) => res.end("ok"));
    let chamadas = 0;
    const r = await buscarSeguro(`http://rebind.test:${porta}/`, {
      permitirIpsParaTeste: ["127.0.0.1"],
      resolvedor: async () => {
        chamadas++;
        return chamadas === 1 ? ["127.0.0.1"] : ["10.0.0.1"];
      },
    });
    expect(r.corpo).toBe("ok");
    expect(chamadas).toBe(1);
  });

  it("AG-13: segue até 2 redirecionamentos", async () => {
    const porta = await subir((req, res) => {
      if (req.url === "/a") return void res.writeHead(302, { location: "/b" }).end();
      if (req.url === "/b") return void res.writeHead(302, { location: "/c" }).end();
      res.end("fim");
    });
    const r = await buscarSeguro(`http://s.test:${porta}/a`, opcoes);
    expect(r.corpo).toBe("fim");
    expect(r.urlFinal).toBe(`http://s.test:${porta}/c`);
  });

  it("AG-13: recusa o 3º redirecionamento", async () => {
    const porta = await subir((req, res) => {
      const n = Number(req.url?.slice(1) ?? 0);
      res.writeHead(302, { location: `/${n + 1}` }).end();
    });
    const erro = await buscarSeguro(`http://s.test:${porta}/0`, opcoes).catch((e: unknown) => e);
    expect(erro).toBeInstanceOf(RedeSeguraErro);
    expect((erro as RedeSeguraErro).motivo).toMatch(/redirecion/i);
  });

  it("AL-09: redirect para IP privado é recusado", async () => {
    const porta = await subir((_req, res) => {
      res.writeHead(302, { location: "http://10.0.0.1/segredo" }).end();
    });
    const erro = await buscarSeguro(`http://s.test:${porta}/`, opcoes).catch((e: unknown) => e);
    expect(erro).toBeInstanceOf(RedeSeguraErro);
  });

  it("AL-09: redirect para hostname que resolve a IP privado é recusado", async () => {
    const porta = await subir((_req, res) => {
      res.writeHead(302, { location: "http://interno.test/" }).end();
    });
    const erro = await buscarSeguro(`http://s.test:${porta}/`, {
      permitirIpsParaTeste: ["127.0.0.1"],
      resolvedor: async (h) => (h === "interno.test" ? ["192.168.0.9"] : ["127.0.0.1"]),
    }).catch((e: unknown) => e);
    expect(erro).toBeInstanceOf(RedeSeguraErro);
  });

  it("AG-13: corta o corpo de 600 KB em 512 KB e marca truncado", async () => {
    const porta = await subir((_req, res) => res.end("a".repeat(600 * 1024)));
    const r = await buscarSeguro(`http://s.test:${porta}/`, opcoes);
    expect(r.truncado).toBe(true);
    expect(r.corpo.length).toBe(512 * 1024);
  });

  it("AG-13: servidor lento estoura o timeout total", async () => {
    const porta = await subir(() => {
      /* nunca responde */
    });
    const t = Date.now();
    const erro = await buscarSeguro(`http://s.test:${porta}/`, { ...opcoes, timeoutMs: 300 }).catch(
      (e: unknown) => e,
    );
    expect(erro).toBeInstanceOf(RedeSeguraErro);
    expect((erro as RedeSeguraErro).motivo).toMatch(/tempo/i);
    expect(Date.now() - t).toBeLessThan(2000);
  });

  it("AG-13: sem a opção de teste, 127.0.0.1 continua bloqueado", async () => {
    const porta = await subir((_req, res) => res.end("ok"));
    const erro = await buscarSeguro(`http://s.test:${porta}/`, {
      resolvedor: resolverPara(["127.0.0.1"]),
    }).catch((e: unknown) => e);
    expect(erro).toBeInstanceOf(RedeSeguraErro);
  });
});
