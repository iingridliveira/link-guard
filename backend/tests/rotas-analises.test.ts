import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import type { FastifyBaseLogger } from "fastify";
import { migrate } from "drizzle-orm/pglite/migrator";
import { fileURLToPath } from "node:url";
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { buildApp } from "../src/app.js";
import { carregarConfig } from "../src/config.js";
import {
  AnalisadorFalso,
  type Analisador,
  type PedidoAnalise,
  type ResultadoAnalise,
} from "../src/agent/porta.js";
import { comBanco } from "../src/db/com-banco.js";
import { criarRepositorio, type Repositorio } from "../src/db/repositorio.js";
import * as schema from "../src/db/schema.js";
import { ErroApi } from "../src/erros.js";
import type { Limitador } from "../src/limites.js";
import { registrarRotasAnalises } from "../src/rotas/analises.js";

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

let pg: PGlite;
let repo: Repositorio;

beforeAll(async () => {
  pg = new PGlite();
  const db = drizzle(pg, { schema });
  await migrate(db, { migrationsFolder: fileURLToPath(new URL("../drizzle", import.meta.url)) });
  repo = criarRepositorio(db);
});

afterAll(async () => {
  await pg.close();
});

/** AnalisadorFalso que conta chamadas. */
function espiao(): Analisador & { chamadas: number } {
  const real = new AnalisadorFalso();
  const e = {
    chamadas: 0,
    analisar(p: PedidoAnalise): Promise<ResultadoAnalise> {
      e.chamadas++;
      return real.analisar(p);
    },
  };
  return e;
}

async function criar(
  analisador: Analisador,
  opcoes: { repo?: Repositorio; timeoutMs?: number; limitador?: Limitador } = {},
) {
  return buildApp({
    config: carregarConfig({}),
    logger: false,
    registrarRotas: (app) =>
      registrarRotasAnalises(app, {
        repo: opcoes.repo ?? repo,
        analisador,
        timeoutMs: opcoes.timeoutMs,
        limitador: opcoes.limitador,
      }),
  });
}

type App = Awaited<ReturnType<typeof criar>>;

function post(app: App, cliente: string, corpo: unknown) {
  return app.inject({
    method: "POST",
    url: "/api/analises",
    headers: { "x-cliente-id": cliente },
    payload: corpo as object,
  });
}

const TEXTO = "Seu pix caiu, confirme em https://banco-falso.example/login agora";

describe("endurecimento (S2-fix-1)", () => {
  it("API-01: caminho codificado não pula o X-Cliente-Id", async () => {
    const analisador = espiao();
    const app = await criar(analisador);
    const res = await app.inject({
      method: "POST",
      url: "/%61pi/analises",
      payload: { texto: TEXTO },
    });
    expect(res.statusCode).toBe(400);
    expect(res.json().erro.codigo).toBe("CLIENTE_ID_INVALIDO");
    expect(analisador.chamadas).toBe(0);
    const lista = await app.inject({ method: "GET", url: "/%61pi/analises" });
    expect(lista.statusCode).toBe(400);
  });

  it("AL-08: corpo acima de 64 KB vira 400 TEXTO_LONGO", async () => {
    const analisador = espiao();
    const app = await criar(analisador);
    const res = await post(app, randomUUID(), { texto: "a".repeat(70 * 1024) });
    expect(res.statusCode).toBe(400);
    const corpo = ErroSchema.parse(res.json());
    expect(corpo.erro.codigo).toBe("TEXTO_LONGO");
    expect(analisador.chamadas).toBe(0);
  });
});

describe("saída do analisador validada (S2-fix-4)", () => {
  const valido = () =>
    new AnalisadorFalso().analisar({
      texto: TEXTO,
      url: "https://banco-falso.example/login",
      outrasUrls: 0,
      signal: new AbortController().signal,
    });

  it.each([
    ["confianca acima de 1", (r: ResultadoAnalise) => (r.veredito.confianca = 1.5)],
    ["confianca negativa", (r: ResultadoAnalise) => (r.veredito.confianca = -0.1)],
    ["motivos vazio", (r: ResultadoAnalise) => (r.veredito.motivos = [])],
    ["mais de 5 motivos", (r: ResultadoAnalise) => (r.veredito.motivos = Array(6).fill("x"))],
    [
      "resultado_resumo acima de 2 KB",
      (r: ResultadoAnalise) =>
        (r.tool_calls = [
          {
            ordem: 1,
            tool: "t",
            argumentos: {},
            resultado_resumo: "a".repeat(2049),
            ok: true,
            latencia_ms: 1,
          },
        ]),
    ],
    ["latencia_ms fracionária", (r: ResultadoAnalise) => (r.latencia_ms = 1.5)],
    [
      "argumentos de tool acima de 2 KB",
      (r: ResultadoAnalise) =>
        (r.tool_calls = [
          {
            ordem: 1,
            tool: "t",
            argumentos: { x: "a".repeat(2100) },
            resultado_resumo: "ok",
            ok: true,
            latencia_ms: 1,
          },
        ]),
    ],
  ])("AG-15: %s → 503 LLM_INDISPONIVEL e nada gravado", async (_nome, estraga) => {
    const cliente = randomUUID();
    const app = await criar({
      analisar: async () => {
        const r = await valido();
        estraga(r);
        return r;
      },
    });
    const res = await post(app, cliente, { texto: TEXTO });
    expect(res.statusCode).toBe(503);
    expect(ErroSchema.parse(res.json()).erro.codigo).toBe("LLM_INDISPONIVEL");
    const lista = await app.inject({
      method: "GET",
      url: "/api/analises",
      headers: { "x-cliente-id": cliente },
    });
    expect(lista.json().itens).toEqual([]);
  });
  it("AG-07: NUL na saída do analisador (ex.: página externa) é removido e a análise é gravada", async () => {
    const cliente = randomUUID();
    const app = await criar({
      analisar: async () => {
        const r = await valido();
        r.veredito.motivos = ["link\u0000 suspeito"];
        r.tool_calls = [
          {
            ordem: 1,
            tool: "t",
            argumentos: { "u\u0000": "a\u0000b" },
            resultado_resumo: "pág\u0000ina",
            ok: true,
            latencia_ms: 1,
          },
        ];
        return r;
      },
    });
    const res = await post(app, cliente, { texto: TEXTO });
    expect(res.statusCode).toBe(201);
    expect(res.json().veredito.motivos).toEqual(["link suspeito"]);
    const det = await app.inject({
      method: "GET",
      url: `/api/analises/${res.json().id}`,
      headers: { "x-cliente-id": cliente },
    });
    expect(det.json().tool_calls[0].resultado_resumo).toBe("página");
  });
});

describe("POST /api/analises", () => {
  it("API-05: devolve 201 com url_analisada = primeira URL e outras_urls = contagem das demais", async () => {
    const app = await criar(new AnalisadorFalso());
    const cliente = randomUUID();
    const res = await post(app, cliente, {
      texto: "veja https://a.example/x, depois http://b.example e https://c.example.",
    });
    expect(res.statusCode).toBe(201);
    const corpo = res.json();
    expect(corpo.url_analisada).toBe("https://a.example/x");
    expect(corpo.outras_urls).toBe(2);
    expect(corpo.texto).toContain("a.example");
    expect(corpo.veredito.classificacao).toBeDefined();
    expect(corpo).not.toHaveProperty("tool_calls");
  });

  it("HI-01: a análise criada aparece no GET por id", async () => {
    const app = await criar(new AnalisadorFalso());
    const cliente = randomUUID();
    const criada = (await post(app, cliente, { texto: TEXTO })).json();
    const res = await app.inject({
      method: "GET",
      url: `/api/analises/${criada.id}`,
      headers: { "x-cliente-id": cliente },
    });
    expect(res.statusCode).toBe(200);
    expect(res.json().id).toBe(criada.id);
    expect(res.json().tool_calls).toEqual([]);
  });

  it.each([
    ["sem corpo", undefined],
    ["texto ausente", {}],
    ["texto vazio", { texto: "" }],
    ["texto que não é string", { texto: 42 }],
  ])("API-02: %s → 400 CORPO_INVALIDO sem chamar o analisador", async (_nome, corpo) => {
    const analisador = espiao();
    const app = await criar(analisador);
    const res = await post(app, randomUUID(), corpo);
    expect(res.statusCode).toBe(400);
    expect(ErroSchema.parse(res.json()).erro.codigo).toBe("CORPO_INVALIDO");
    expect(analisador.chamadas).toBe(0);
  });

  it("API-02: texto com caractere NUL → 400 CORPO_INVALIDO sem chamar o analisador", async () => {
    const analisador = espiao();
    const app = await criar(analisador);
    const res = await post(app, randomUUID(), { texto: "https://a.example/\u0000x" });
    expect(res.statusCode).toBe(400);
    expect(ErroSchema.parse(res.json()).erro.codigo).toBe("CORPO_INVALIDO");
    expect(analisador.chamadas).toBe(0);
  });

  it("AG-15: campo de texto do veredito acima do limite → 503 LLM_INDISPONIVEL", async () => {
    const app = await criar({
      analisar: async () => {
        const r = await new AnalisadorFalso().analisar({
          texto: TEXTO,
          url: "https://banco-falso.example/login",
          outrasUrls: 0,
          signal: new AbortController().signal,
        });
        r.veredito.recomendacao = "x".repeat(100_000);
        return r;
      },
    });
    const res = await post(app, randomUUID(), { texto: TEXTO });
    expect(res.statusCode).toBe(503);
  });

  it("API-02: JSON malformado → 400 CORPO_INVALIDO", async () => {
    const analisador = espiao();
    const app = await criar(analisador);
    const res = await app.inject({
      method: "POST",
      url: "/api/analises",
      headers: { "x-cliente-id": randomUUID(), "content-type": "application/json" },
      payload: "{texto:",
    });
    expect(res.statusCode).toBe(400);
    expect(res.json().erro.codigo).toBe("CORPO_INVALIDO");
    expect(analisador.chamadas).toBe(0);
  });

  it("AL-08: mais de 5.000 caracteres → 400 TEXTO_LONGO sem chamar o analisador", async () => {
    const analisador = espiao();
    const app = await criar(analisador);
    const res = await post(app, randomUUID(), { texto: "https://a.example " + "x".repeat(5000) });
    expect(res.statusCode).toBe(400);
    expect(ErroSchema.parse(res.json()).erro.codigo).toBe("TEXTO_LONGO");
    expect(analisador.chamadas).toBe(0);
  });

  it("AL-08: exatamente 5.000 caracteres é aceito", async () => {
    const app = await criar(new AnalisadorFalso());
    const url = "https://a.example";
    const res = await post(app, randomUUID(), {
      texto: url + " " + "x".repeat(5000 - url.length - 1),
    });
    expect(res.statusCode).toBe(201);
  });

  it("AL-08: conta caracteres reais — 5.000 com emojis é aceito", async () => {
    const app = await criar(new AnalisadorFalso());
    const url = "https://a.example";
    const res = await post(app, randomUUID(), {
      texto: url + " " + "😀".repeat(5000 - url.length - 1),
    });
    expect(res.statusCode).toBe(201);
  });

  it("AL-07: texto sem URL http(s) → 400 SEM_LINK sem chamar o analisador", async () => {
    const analisador = espiao();
    const app = await criar(analisador);
    for (const texto of ["oi, tudo bem?", "ftp://a.example/x", "www.banco.example sem esquema"]) {
      const res = await post(app, randomUUID(), { texto });
      expect(res.statusCode).toBe(400);
      const corpo = ErroSchema.parse(res.json());
      expect(corpo.erro.codigo).toBe("SEM_LINK");
      expect(corpo.erro.mensagem).toBe("Não encontrei nenhum link para analisar.");
    }
    expect(analisador.chamadas).toBe(0);
  });

  it("AG-15: registra só metadados permitidos da falha da IA", async () => {
    const aviso = vi.fn();
    const falha = Object.assign(new Error("resposta privada do provedor"), {
      status: 401,
      headers: { authorization: "valor de teste" },
    });
    const app = await buildApp({
      config: carregarConfig({}),
      logger: false,
      registrarRotas: (a) => {
        a.addHook("onRequest", async (req) => {
          req.log.warn = aviso;
        });
        registrarRotasAnalises(a, {
          repo,
          analisador: {
            analisar: async () => {
              throw falha;
            },
          },
        });
      },
    });
    try {
      const res = await post(app, randomUUID(), { texto: TEXTO });
      expect(res.statusCode).toBe(503);
      expect(ErroSchema.parse(res.json()).erro.codigo).toBe("LLM_INDISPONIVEL");
      expect(aviso.mock.calls).toEqual([
        [{ etapa: "analisador", statusProvedor: 401 }, "falha na análise de IA"],
      ]);
    } finally {
      await app.close();
    }
  });

  it("AG-15: analisador que lança erro → 503 LLM_INDISPONIVEL e nada é gravado", async () => {
    const cliente = randomUUID();
    const app = await criar({
      analisar: async () => {
        throw new Error("provedor fora");
      },
    });
    const res = await post(app, cliente, { texto: TEXTO });
    expect(res.statusCode).toBe(503);
    expect(ErroSchema.parse(res.json()).erro.codigo).toBe("LLM_INDISPONIVEL");
    expect(await repo.listar(cliente)).toEqual([]);
  });

  it("API-06: analisador que passa do limite → 503 LLM_INDISPONIVEL, nada gravado e signal abortado", async () => {
    const cliente = randomUUID();
    let sinal: AbortSignal | undefined;
    const app = await criar(
      {
        analisar: (p) => {
          sinal = p.signal;
          return new Promise<ResultadoAnalise>(() => {});
        },
      },
      { timeoutMs: 30 },
    );
    const res = await post(app, cliente, { texto: TEXTO });
    expect(res.statusCode).toBe(503);
    expect(ErroSchema.parse(res.json()).erro.codigo).toBe("LLM_INDISPONIVEL");
    expect(sinal?.aborted).toBe(true);
    expect(await repo.listar(cliente)).toEqual([]);
  });

  it("API-06: limite diário lento conta no prazo: 503, IA não chamada e reserva devolvida", async () => {
    const analisador = espiao();
    const liberar = vi.fn();
    let responder: (l: () => void) => void = () => {};
    const app = await criar(analisador, {
      timeoutMs: 20,
      limitador: { verificar: () => new Promise((r) => (responder = r)) },
    });
    const res = await post(app, randomUUID(), { texto: TEXTO });
    expect(res.statusCode).toBe(503);
    expect(ErroSchema.parse(res.json()).erro.codigo).toBe("BANCO_INDISPONIVEL");
    expect(analisador.chamadas).toBe(0);
    responder(liberar); // o banco responde tarde demais
    await vi.waitFor(() => expect(liberar).toHaveBeenCalledTimes(1));
  });

  it("HI-04: a falha do banco vai para o log com a operação e o código, sem dados do pedido", async () => {
    const error = vi.fn();
    const falha = new Error("insert into analises values ('dado-sentinela')", {
      cause: { code: "ECONNREFUSED" },
    });
    await expect(
      comBanco({ error } as unknown as FastifyBaseLogger, "criar_analise", () =>
        Promise.reject(falha),
      ),
    ).rejects.toMatchObject({ status: 503, codigo: "BANCO_INDISPONIVEL" });
    expect(error.mock.calls).toEqual([
      [{ operacao: "criar_analise", codigoBanco: "ECONNREFUSED" }, "falha ao acessar o banco"],
    ]);

    const limite = new ErroApi(429, "LIMITE_EXCEDIDO");
    await expect(
      comBanco({ error } as unknown as FastifyBaseLogger, "x", () => Promise.reject(limite)),
    ).rejects.toBe(limite);
    expect(error).toHaveBeenCalledTimes(1);
  });

  it("HI-04: banco fora ao gravar → 503 BANCO_INDISPONIVEL", async () => {
    const quebrado = {
      ...repo,
      criar: vi.fn().mockRejectedValue(new Error("connection refused")),
    } as unknown as Repositorio;
    const app = await criar(new AnalisadorFalso(), { repo: quebrado });
    const res = await post(app, randomUUID(), { texto: TEXTO });
    expect(res.statusCode).toBe(503);
    expect(ErroSchema.parse(res.json()).erro.codigo).toBe("BANCO_INDISPONIVEL");
  });
});

describe("GET e DELETE /api/analises", () => {
  it("API-01: sem X-Cliente-Id válido, cada rota responde 400 CLIENTE_ID_INVALIDO", async () => {
    const app = await criar(new AnalisadorFalso());
    const id = randomUUID();
    const rotas = [
      { method: "POST", url: "/api/analises" },
      { method: "GET", url: "/api/analises" },
      { method: "GET", url: `/api/analises/${id}` },
      { method: "DELETE", url: `/api/analises/${id}` },
    ] as const;
    for (const rota of rotas) {
      for (const headers of [{}, { "x-cliente-id": "nao-e-uuid" }]) {
        const res = await app.inject({ ...rota, headers });
        expect(res.statusCode).toBe(400);
        expect(res.json().erro.codigo).toBe("CLIENTE_ID_INVALIDO");
      }
    }
  });

  it("HI-02: a listagem traz só as análises do próprio cliente, mais recentes primeiro", async () => {
    const app = await criar(new AnalisadorFalso());
    const a = randomUUID();
    const b = randomUUID();
    const primeira = (await post(app, a, { texto: "https://um.example" })).json();
    const segunda = (await post(app, a, { texto: "https://dois.example" })).json();
    await post(app, b, { texto: "https://outro.example" });
    const res = await app.inject({
      method: "GET",
      url: "/api/analises",
      headers: { "x-cliente-id": a },
    });
    expect(res.statusCode).toBe(200);
    const ids = res.json().itens.map((i: { id: string }) => i.id);
    expect(ids).toEqual([segunda.id, primeira.id]);
  });

  it("API-03: GET e DELETE de análise de outro cliente → 404 NAO_ENCONTRADA, igual a inexistente", async () => {
    const app = await criar(new AnalisadorFalso());
    const dono = randomUUID();
    const outro = randomUUID();
    const criada = (await post(app, dono, { texto: TEXTO })).json();

    for (const method of ["GET", "DELETE"] as const) {
      const alheia = await app.inject({
        method,
        url: `/api/analises/${criada.id}`,
        headers: { "x-cliente-id": outro },
      });
      const inexistente = await app.inject({
        method,
        url: `/api/analises/${randomUUID()}`,
        headers: { "x-cliente-id": outro },
      });
      expect(alheia.statusCode).toBe(404);
      expect(ErroSchema.parse(alheia.json()).erro.codigo).toBe("NAO_ENCONTRADA");
      expect(alheia.json()).toEqual(inexistente.json());
    }
    // O DELETE do outro cliente não apagou nada.
    expect(await repo.buscar(dono, criada.id)).not.toBeNull();
  });

  it("API-03: id que não é UUID → 404 NAO_ENCONTRADA", async () => {
    const app = await criar(new AnalisadorFalso());
    const res = await app.inject({
      method: "GET",
      url: "/api/analises/abc",
      headers: { "x-cliente-id": randomUUID() },
    });
    expect(res.statusCode).toBe(404);
    expect(res.json().erro.codigo).toBe("NAO_ENCONTRADA");
  });

  it("HI-06: DELETE do próprio cliente → 204 sem corpo e a análise some", async () => {
    const app = await criar(new AnalisadorFalso());
    const cliente = randomUUID();
    const criada = (await post(app, cliente, { texto: TEXTO })).json();
    const res = await app.inject({
      method: "DELETE",
      url: `/api/analises/${criada.id}`,
      headers: { "x-cliente-id": cliente },
    });
    expect(res.statusCode).toBe(204);
    expect(res.body).toBe("");
    const depois = await app.inject({
      method: "GET",
      url: `/api/analises/${criada.id}`,
      headers: { "x-cliente-id": cliente },
    });
    expect(depois.statusCode).toBe(404);
  });

  it("HI-04: banco fora na leitura, listagem e exclusão → 503 BANCO_INDISPONIVEL", async () => {
    const falha = () => vi.fn().mockRejectedValue(new Error("connection refused"));
    const quebrado = {
      criar: falha(),
      listar: falha(),
      buscar: falha(),
      apagar: falha(),
    } as unknown as Repositorio;
    const app = await criar(new AnalisadorFalso(), { repo: quebrado });
    const id = randomUUID();
    for (const [method, url] of [
      ["GET", "/api/analises"],
      ["GET", `/api/analises/${id}`],
      ["DELETE", `/api/analises/${id}`],
    ] as const) {
      const res = await app.inject({ method, url, headers: { "x-cliente-id": randomUUID() } });
      expect(res.statusCode).toBe(503);
      expect(ErroSchema.parse(res.json()).erro.codigo).toBe("BANCO_INDISPONIVEL");
    }
  });
});
