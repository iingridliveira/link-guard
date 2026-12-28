import { describe, it, expect } from "vitest";
import { z } from "zod";
import { buildApp } from "../src/app.js";
import { carregarConfig } from "../src/config.js";

const ErroSchema = z.object({
  erro: z.object({
    codigo: z.enum([
      "CLIENTE_ID_INVALIDO",
      "CORPO_INVALIDO",
      "SEM_LINK",
      "TEXTO_LONGO",
      "NAO_ENCONTRADA",
      "LIMITE_EXCEDIDO",
      "BANCO_INDISPONIVEL",
      "LLM_INDISPONIVEL",
      "ERRO_INTERNO",
    ]),
    mensagem: z.string().min(1),
  }),
});

const CLIENTE = "3f2b8c1e-5d4a-4b6f-9a7e-1c2d3e4f5a6b";
const ORIGEM = "http://localhost:5173";

function criar(extra?: (app: Awaited<ReturnType<typeof buildApp>>) => void) {
  return buildApp({
    config: carregarConfig({ CORS_ORIGENS: ORIGEM }),
    registrarRotas: extra,
    logger: false,
  });
}

describe("API-04: saúde, CORS e rota inexistente sem X-Cliente-Id", () => {
  it("API-04: GET /api/saude responde 200 { ok: true } sem cabeçalho", async () => {
    const app = await criar();
    const res = await app.inject({ method: "GET", url: "/api/saude" });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ ok: true });
  });

  it("API-04: OPTIONS /api/analises sem o cabeçalho não recebe 400 e traz CORS", async () => {
    const app = await criar();
    const res = await app.inject({
      method: "OPTIONS",
      url: "/api/analises",
      headers: {
        origin: ORIGEM,
        "access-control-request-method": "POST",
        "access-control-request-headers": "content-type,x-cliente-id",
      },
    });
    expect(res.statusCode).toBeLessThan(300);
    expect(res.headers["access-control-allow-origin"]).toBe(ORIGEM);
    expect(String(res.headers["access-control-allow-headers"]).toLowerCase()).toContain(
      "x-cliente-id",
    );
  });

  it("API-04: origem fora de CORS_ORIGENS não recebe allow-origin", async () => {
    const app = await criar();
    const res = await app.inject({
      method: "GET",
      url: "/api/saude",
      headers: { origin: "http://malicioso.example" },
    });
    expect(res.headers["access-control-allow-origin"]).toBeUndefined();
  });

  it("API-04: rota inexistente sem o cabeçalho responde 404 NAO_ENCONTRADA", async () => {
    const app = await criar();
    const res = await app.inject({ method: "GET", url: "/api/nao-existe" });
    expect(res.statusCode).toBe(404);
    expect(ErroSchema.parse(res.json()).erro.codigo).toBe("NAO_ENCONTRADA");
  });

  it("API-04: rota fora de /api inexistente também responde 404 NAO_ENCONTRADA", async () => {
    const app = await criar();
    const res = await app.inject({ method: "GET", url: "/qualquer" });
    expect(res.statusCode).toBe(404);
    expect(ErroSchema.parse(res.json()).erro.codigo).toBe("NAO_ENCONTRADA");
  });
});

describe("API-01: X-Cliente-Id obrigatório", () => {
  const registrar = (app: Awaited<ReturnType<typeof buildApp>>) => {
    app.get("/api/teste", async () => ({ ok: true }));
  };

  it("API-01: sem cabeçalho responde 400 CLIENTE_ID_INVALIDO", async () => {
    const app = await criar(registrar);
    const res = await app.inject({ method: "GET", url: "/api/teste" });
    expect(res.statusCode).toBe(400);
    expect(ErroSchema.parse(res.json()).erro.codigo).toBe("CLIENTE_ID_INVALIDO");
  });

  it("API-01: valor que não é UUID responde 400 CLIENTE_ID_INVALIDO", async () => {
    const app = await criar(registrar);
    const res = await app.inject({
      method: "GET",
      url: "/api/teste",
      headers: { "x-cliente-id": "nao-e-uuid" },
    });
    expect(res.statusCode).toBe(400);
    expect(ErroSchema.parse(res.json()).erro.codigo).toBe("CLIENTE_ID_INVALIDO");
  });

  it("API-01: UUID válido passa pelo hook", async () => {
    const app = await criar(registrar);
    const res = await app.inject({
      method: "GET",
      url: "/api/teste",
      headers: { "x-cliente-id": CLIENTE },
    });
    expect(res.statusCode).toBe(200);
  });
});

describe("API-02 e API-08: erros padronizados em pt-BR", () => {
  it("API-02: 500 ERRO_INTERNO sem vazar stack nem a mensagem original", async () => {
    const app = await criar((a) => {
      a.get("/api/quebra", async () => {
        throw new Error("segredo-interno do banco");
      });
    });
    const res = await app.inject({
      method: "GET",
      url: "/api/quebra",
      headers: { "x-cliente-id": CLIENTE },
    });
    expect(res.statusCode).toBe(500);
    const corpo = ErroSchema.parse(res.json());
    expect(corpo.erro.codigo).toBe("ERRO_INTERNO");
    expect(res.body).not.toContain("segredo-interno");
    expect(res.body).not.toContain("stack");
    expect(res.body).not.toMatch(/\bat\s.+\(.+:\d+:\d+\)/);
  });

  it("API-02: JSON malformado vira 400 CORPO_INVALIDO no formato Erro", async () => {
    const app = await criar((a) => {
      a.post("/api/eco", async (req) => req.body);
    });
    const res = await app.inject({
      method: "POST",
      url: "/api/eco",
      headers: { "x-cliente-id": CLIENTE, "content-type": "application/json" },
      payload: "{ quebrado",
    });
    expect(res.statusCode).toBe(400);
    expect(ErroSchema.parse(res.json()).erro.codigo).toBe("CORPO_INVALIDO");
  });

  it("API-02: 503 usa só BANCO_INDISPONIVEL ou LLM_INDISPONIVEL", async () => {
    const { ErroApi } = await import("../src/erros.js");
    const app = await criar((a) => {
      a.get("/api/banco", async () => {
        throw new ErroApi(503, "BANCO_INDISPONIVEL");
      });
      a.get("/api/llm", async () => {
        throw new ErroApi(503, "LLM_INDISPONIVEL");
      });
    });
    for (const [url, codigo] of [
      ["/api/banco", "BANCO_INDISPONIVEL"],
      ["/api/llm", "LLM_INDISPONIVEL"],
    ] as const) {
      const res = await app.inject({ method: "GET", url, headers: { "x-cliente-id": CLIENTE } });
      expect(res.statusCode).toBe(503);
      expect(ErroSchema.parse(res.json()).erro.codigo).toBe(codigo);
    }
  });

  it("API-08: mensagem de cada código está em português do Brasil", async () => {
    const { MENSAGENS } = await import("../src/erros.js");
    expect(MENSAGENS.CLIENTE_ID_INVALIDO).toMatch(/identificador|cliente/i);
    expect(MENSAGENS.NAO_ENCONTRADA).toMatch(/não/i);
    expect(MENSAGENS.ERRO_INTERNO).toMatch(/erro|inesperado/i);
    for (const m of Object.values(MENSAGENS)) expect(m.length).toBeGreaterThan(10);
  });

  it("API-08: 404 traz mensagem em pt-BR", async () => {
    const app = await criar();
    const res = await app.inject({ method: "GET", url: "/api/x" });
    expect(ErroSchema.parse(res.json()).erro.mensagem).toMatch(/não/i);
  });
});

describe("config", () => {
  it("API-04: CORS_ORIGENS separa por vírgula e ignora espaços", () => {
    const c = carregarConfig({ CORS_ORIGENS: "http://a.com, http://b.com ," });
    expect(c.corsOrigens).toEqual(["http://a.com", "http://b.com"]);
  });

  it("API-04: porta padrão 3333", () => {
    expect(carregarConfig({}).porta).toBe(3333);
  });
});

describe("cabeçalhos de proteção", () => {
  it("API-12: nosniff em toda resposta e no-store nas análises, inclusive nos erros", async () => {
    const app = await criar((a) => {
      a.get("/api/analises", async () => ({ itens: [] }));
    });
    const headers = { "x-cliente-id": CLIENTE };
    const ok = await app.inject({ method: "GET", url: "/api/analises", headers });
    const semId = await app.inject({ method: "GET", url: "/api/analises" });
    expect([ok.statusCode, semId.statusCode]).toEqual([200, 400]);
    for (const r of [ok, semId]) {
      expect(r.headers["x-content-type-options"]).toBe("nosniff");
      expect(r.headers["cache-control"]).toBe("private, no-store");
    }
    const saude = await app.inject({ method: "GET", url: "/api/saude" });
    expect(saude.headers["x-content-type-options"]).toBe("nosniff");
    expect(saude.headers["cache-control"]).toBeUndefined();
  });
});
