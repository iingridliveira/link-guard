import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { eq } from "drizzle-orm";
import { fileURLToPath } from "node:url";
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "../src/app.js";
import { carregarConfig } from "../src/config.js";
import { AnalisadorFalso } from "../src/agente/porta.js";
import { criarRepositorio, type NovaAnalise } from "../src/db/repositorio.js";
import * as schema from "../src/db/schema.js";
import { aplicarRetencao } from "../src/retencao.js";
import { registrarRotasAnalises } from "../src/rotas/analises.js";

let pg: PGlite;
let db: ReturnType<typeof drizzle<typeof schema>>;

beforeAll(async () => {
  pg = new PGlite();
  db = drizzle(pg, { schema });
  await migrate(db, { migrationsFolder: fileURLToPath(new URL("../drizzle", import.meta.url)) });
});

afterAll(async () => {
  await pg.close();
});

const DIA = 24 * 3600 * 1000;

function nova(): NovaAnalise {
  return {
    texto: "olha https://x.example/a",
    url_analisada: "https://x.example/a",
    outras_urls: 0,
    veredito: {
      classificacao: "suspicious",
      confianca: 0.7,
      marca_imitada: null,
      motivos: ["motivo"],
      recomendacao: "não clique",
      sinais_de_manipulacao: false,
    },
    tokens_entrada: 1,
    tokens_saida: 1,
    custo_usd: 0,
    latencia_ms: 1,
    tool_calls: [
      {
        ordem: 1,
        tool: "regras",
        argumentos: {},
        resultado_resumo: "ok",
        ok: true,
        latencia_ms: 1,
      },
    ],
  };
}

async function envelhecer(id: string, dias: number, agora: number) {
  await db
    .update(schema.analises)
    .set({ criadaEm: new Date(agora - dias * DIA) })
    .where(eq(schema.analises.id, id));
}

describe("retenção do texto", () => {
  it("API-11: texto vira null só nas análises mais velhas que o limite, mantendo veredito e tool calls", async () => {
    const repo = criarRepositorio(db);
    const cliente = randomUUID();
    const agora = Date.now();
    const velha = await repo.criar(cliente, nova());
    const recente = await repo.criar(cliente, nova());
    await envelhecer(velha.id, 31, agora);
    await envelhecer(recente.id, 29, agora);

    const afetadas = await aplicarRetencao(db, { dias: 30, agora: () => agora });
    expect(afetadas).toBeGreaterThanOrEqual(1);

    const v = await repo.buscar(cliente, velha.id);
    expect(v?.texto).toBeNull();
    expect(v?.veredito).toEqual(velha.veredito);
    expect(v?.url_analisada).toBe(velha.url_analisada);
    expect(v?.outras_urls).toBe(velha.outras_urls);
    expect(v?.tool_calls).toHaveLength(1);

    const r = await repo.buscar(cliente, recente.id);
    expect(r?.texto).toBe("olha https://x.example/a");
  });

  it("API-11: relógio simulado — a mesma análise só perde o texto depois de passar o prazo", async () => {
    const repo = criarRepositorio(db);
    const cliente = randomUUID();
    const criada = await repo.criar(cliente, nova());
    const t0 = new Date(criada.criada_em).getTime();
    await aplicarRetencao(db, { dias: 30, agora: () => t0 + 29 * DIA });
    expect((await repo.buscar(cliente, criada.id))?.texto).not.toBeNull();
    await aplicarRetencao(db, { dias: 30, agora: () => t0 + 31 * DIA });
    expect((await repo.buscar(cliente, criada.id))?.texto).toBeNull();
  });

  it("API-11: GET /api/analises/:id devolve texto: null depois da limpeza", async () => {
    const repo = criarRepositorio(db);
    const cliente = randomUUID();
    const agora = Date.now();
    const a = await repo.criar(cliente, nova());
    await envelhecer(a.id, 40, agora);
    await aplicarRetencao(db, { dias: 30, agora: () => agora });
    const app = await buildApp({
      config: carregarConfig({}),
      logger: false,
      registrarRotas: (x) => registrarRotasAnalises(x, { repo, analisador: new AnalisadorFalso() }),
    });
    const res = await app.inject({
      method: "GET",
      url: `/api/analises/${a.id}`,
      headers: { "x-cliente-id": cliente },
    });
    expect(res.statusCode).toBe(200);
    expect(res.json().texto).toBeNull();
    expect(res.json().veredito.classificacao).toBe("suspicious");
  });

  it("API-11: RETENCAO_TEXTO_DIAS vem do ambiente, padrão 30", () => {
    expect(carregarConfig({}).retencaoTextoDias).toBe(30);
    expect(carregarConfig({ RETENCAO_TEXTO_DIAS: "7" }).retencaoTextoDias).toBe(7);
  });
});
