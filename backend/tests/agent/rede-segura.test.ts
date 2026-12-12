import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, describe, expect, it } from "vitest";
import { buscarSeguro, motivoIpBloqueado, RedeSeguraErro } from "../../src/agent/rede-segura.js";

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
    ["IPv4 mapeado ::ffff:0:a.b.c.d", "::ffff:0:127.0.0.1"],
    ["IPv4 mapeado ::ffff:0:a.b.c.d (hex)", "::ffff:0:a00:1"],
    ["NAT64 64:ff9b::/96 loopback", "64:ff9b::7f00:1"],
    ["NAT64 64:ff9b::/96 privado", "64:ff9b::10.0.0.1"],
    ["NAT64 local 64:ff9b:1::/48", "64:ff9b:1::a00:1"],
    ["6to4 2002::/16 loopback", "2002:7f00:1::"],
    ["6to4 2002::/16 metadata", "2002:a9fe:a9fe::1"],
    ["Teredo 2001::/32", "2001:0:4136:e378:8000:63bf:3fff:fdd2"],
    ["0.0.0.0/8", "0.1.2.3"],
    ["192.0.0.0/24", "192.0.0.8"],
    ["TEST-NET-1 192.0.2.0/24", "192.0.2.10"],
    ["198.18.0.0/15", "198.18.0.1"],
    ["198.18.0.0/15 fim", "198.19.255.254"],
    ["TEST-NET-2 198.51.100.0/24", "198.51.100.7"],
    ["TEST-NET-3 203.0.113.0/24", "203.0.113.9"],
    ["multicast 224.0.0.0/4", "224.0.0.1"],
    ["multicast fim", "239.255.255.250"],
    ["reservado 240.0.0.0/4", "240.0.0.1"],
    ["broadcast", "255.255.255.255"],
  ];
  for (const [nome, ip] of bloqueados) {
    it(`AL-09: recusa ${nome} (${ip})`, async () => {
      expect(motivoIpBloqueado(ip)).not.toBeNull();
      const erro = await recusa("https://exemplo.com.br/", [ip]);
      expect(erro.motivo).toMatch(/não permitido/);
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

  it("AL-09: recusa URL inválida", async () => {
    await recusa("não é url");
  });

  it("AL-09: IP público não é recusado pela checagem de IP", () => {
    expect(motivoIpBloqueado("93.184.215.14")).toBeNull();
    expect(motivoIpBloqueado("2606:2800:220:1::1")).toBeNull();
    expect(motivoIpBloqueado("::ffff:93.184.215.14")).toBeNull();
    expect(motivoIpBloqueado("64:ff9b::5db8:d70e")).toBeNull();
  });

  it("AL-09: URL com credenciais (user:pass@) é recusada com motivo em pt-BR", async () => {
    const erro = await recusa("https://usuario:senha@exemplo.com.br/");
    expect(erro.motivo).toMatch(/credenciais/i);
    const so = await recusa("https://usuario@exemplo.com.br/");
    expect(so.motivo).toMatch(/credenciais/i);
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

  it("AG-13: sem a opção de teste, 127.0.0.1 continua bloqueado (pelo IP, não pela porta)", async () => {
    const porta = await subir((_req, res) => res.end("ok"));
    const erro = await buscarSeguro(`http://s.test:${porta}/`, {
      resolvedor: resolverPara(["127.0.0.1"]),
    }).catch((e: unknown) => e);
    expect(erro).toBeInstanceOf(RedeSeguraErro);
    expect((erro as RedeSeguraErro).motivo).toMatch(/loopback/i);
  });

  it("AG-13: o timeout de 5 s também cobre o DNS (resolvedor que nunca responde)", async () => {
    const t = Date.now();
    const erro = await buscarSeguro("http://dns-lento.test/", {
      resolvedor: () => new Promise<string[]>(() => {}),
      timeoutMs: 300,
    }).catch((e: unknown) => e);
    expect(erro).toBeInstanceOf(RedeSeguraErro);
    expect((erro as RedeSeguraErro).motivo).toMatch(/tempo/i);
    expect(Date.now() - t).toBeLessThan(2000);
  });

  it("AG-13: pede accept-encoding: identity e nunca envia Authorization", async () => {
    let cabecalhos: Record<string, unknown> = {};
    const porta = await subir((req, res) => {
      cabecalhos = req.headers;
      res.end("ok");
    });
    await buscarSeguro(`http://s.test:${porta}/`, opcoes);
    expect(cabecalhos["accept-encoding"]).toBe("identity");
    expect(cabecalhos.authorization).toBeUndefined();
  });

  it("AG-13: recusa content-encoding diferente de identity (bomba de descompressão)", async () => {
    const porta = await subir((_req, res) => {
      res.writeHead(200, { "content-encoding": "gzip", "content-type": "text/html" });
      res.end(Buffer.from([0x1f, 0x8b, 0x08, 0, 0, 0, 0, 0]));
    });
    const erro = await buscarSeguro(`http://s.test:${porta}/`, opcoes).catch((e: unknown) => e);
    expect(erro).toBeInstanceOf(RedeSeguraErro);
    expect((erro as RedeSeguraErro).motivo).toMatch(/codifica|compact/i);
  });

  it("AG-13: aceita content-encoding: identity explícito", async () => {
    const porta = await subir((_req, res) => {
      res.writeHead(200, { "content-encoding": "identity" });
      res.end("ok");
    });
    const r = await buscarSeguro(`http://s.test:${porta}/`, opcoes);
    expect(r.corpo).toBe("ok");
  });

  it("AG-13: com proxy de ambiente ativo desde a inicialização do processo, a conexão vai ao IP checado", async () => {
    // NODE_USE_ENV_PROXY é lido quando o Node inicia: só um processo novo prova a regra.
    // O processo filho também faz um http.get comum, para provar que o proxy de ambiente está ativo nele.
    const porta = await subir((_req, res) => res.end("alvo"));
    const proxy = createServer((_req, res) => res.end("proxy"));
    await new Promise<void>((r) => proxy.listen(0, "127.0.0.1", r));
    const portaProxy = (proxy.address() as AddressInfo).port;
    const modulo = new URL("../../src/agent/rede-segura.ts", import.meta.url).href;
    const script = `
      import http from "node:http";
      const { buscarSeguro } = await import(${JSON.stringify(modulo)});
      const comum = await new Promise((ok, falha) => http.get("http://s.test:${porta}/", (r) => {
        let b = ""; r.on("data", (c) => (b += c)); r.on("end", () => ok(b));
      }).on("error", falha));
      const seguro = await buscarSeguro("http://s.test:${porta}/", {
        resolvedor: async () => ["127.0.0.1"], permitirIpsParaTeste: ["127.0.0.1"],
      });
      console.log(JSON.stringify({ comum, seguro: seguro.corpo }));
    `;
    const { execFile } = await import("node:child_process");
    const env: NodeJS.ProcessEnv = {
      ...process.env,
      NODE_USE_ENV_PROXY: "1",
      HTTP_PROXY: `http://127.0.0.1:${portaProxy}`,
      http_proxy: `http://127.0.0.1:${portaProxy}`,
    };
    delete env.NO_PROXY;
    delete env.no_proxy;
    try {
      const saida = await new Promise<string>((ok, falha) =>
        execFile(
          process.execPath,
          ["--import", "tsx", "--input-type=module", "-e", script],
          { env, cwd: process.cwd() },
          (e, out, err) => (e ? falha(new Error(err || e.message)) : ok(out)),
        ),
      );
      const r = JSON.parse(saida.trim().split("\n").pop()!) as { comum: string; seguro: string };
      expect(r.comum).toBe("proxy");
      expect(r.seguro).toBe("alvo");
    } finally {
      await new Promise<void>((r) => proxy.close(() => r()));
    }
  }, 20_000);

  it("AG-13: ignora proxy de ambiente; a conexão vai ao IP checado", async () => {
    let chegouNoAlvo = false;
    const porta = await subir((_req, res) => {
      chegouNoAlvo = true;
      res.end("alvo");
    });
    let chegouNoProxy = false;
    const proxy = createServer((_req, res) => {
      chegouNoProxy = true;
      res.end("proxy");
    });
    await new Promise<void>((r) => proxy.listen(0, "127.0.0.1", r));
    const portaProxy = (proxy.address() as AddressInfo).port;
    const chaves = ["HTTP_PROXY", "http_proxy", "HTTPS_PROXY", "https_proxy", "NODE_USE_ENV_PROXY"];
    const antes = Object.fromEntries(chaves.map((k) => [k, process.env[k]]));
    for (const k of chaves.slice(0, 4)) process.env[k] = `http://127.0.0.1:${portaProxy}`;
    process.env.NODE_USE_ENV_PROXY = "1";
    delete process.env.NO_PROXY;
    delete process.env.no_proxy;
    try {
      const r = await buscarSeguro(`http://s.test:${porta}/`, opcoes);
      expect(r.corpo).toBe("alvo");
      expect(chegouNoAlvo).toBe(true);
      expect(chegouNoProxy).toBe(false);
    } finally {
      for (const k of chaves) {
        if (antes[k] === undefined) delete process.env[k];
        else process.env[k] = antes[k];
      }
      proxy.closeAllConnections();
      await new Promise<void>((r) => proxy.close(() => r()));
    }
  });
});

describe("AL-09: faixas IPv6 especiais", () => {
  it.each(["fec0::1", "ff02::1", "2001:db8::1"])("AL-09: %s é bloqueado", (ip) => {
    expect(motivoIpBloqueado(ip)).not.toBeNull();
  });
  it("AL-09: IPv6 público continua permitido", () => {
    expect(motivoIpBloqueado("2606:4700:4700::1111")).toBeNull();
  });
});

describe("rede segura: revisão do PR #27", () => {
  it("AG-13: sinal já abortado antes da chamada cancela sem acessar a rede", async () => {
    let chamou = false;
    const controle = new AbortController();
    controle.abort();
    const erro = await buscarSeguro("http://s.test/", {
      signal: controle.signal,
      resolvedor: async () => {
        chamou = true;
        return ["127.0.0.1"];
      },
      permitirIpsParaTeste: ["127.0.0.1"],
    }).catch((e: unknown) => e);
    expect(erro).toBeInstanceOf(RedeSeguraErro);
    expect(chamou).toBe(false);
  });

  it("AL-09: em produção, permitirIpsParaTeste é ignorado", async () => {
    const antes = process.env.NODE_ENV;
    process.env.NODE_ENV = "production";
    try {
      const erro = await buscarSeguro("http://s.test/", {
        resolvedor: async () => ["127.0.0.1"],
        permitirIpsParaTeste: ["127.0.0.1"],
      }).catch((e: unknown) => e);
      expect(erro).toBeInstanceOf(RedeSeguraErro);
      expect((erro as RedeSeguraErro).motivo).toMatch(/não permitido/i);
    } finally {
      process.env.NODE_ENV = antes;
    }
  });
});
