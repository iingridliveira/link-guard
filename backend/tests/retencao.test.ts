import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { eq } from "drizzle-orm";
import { fileURLToPath } from "node:url";
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { buildApp } from "../src/app.js";
import { carregarConfig } from "../src/config.js";
import { AnalisadorFalso } from "../src/agent/porta.js";
import { criarRepositorio, type NovaAnalise } from "../src/db/repositorio.js";
import * as schema from "../src/db/schema.js";
import { agendarRetencao, aplicarRetencao } from "../src/retencao.js";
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

  it("MU-02: aplicarRetencao também apaga propostas expiradas do mural em lote limitado", async () => {
    await db.delete(schema.propostasMural);
    const repo = criarRepositorio(db);
    const cliente = randomUUID();
    const agora = Date.now();
    const a1 = await repo.criar(cliente, nova());
    const a2 = await repo.criar(cliente, nova());
    const a3 = await repo.criar(cliente, nova());
    await db.insert(schema.propostasMural).values([
      {
        analiseId: a1.id,
        clienteId: cliente,
        dominioDesarmado: "expirada-1[.]com[.]br",
        marca: null,
        aviso: "Aviso",
        criadaEm: new Date(agora - 7200_000),
        expiraEm: new Date(agora - 3600_000),
      },
      {
        analiseId: a2.id,
        clienteId: cliente,
        dominioDesarmado: "expirada-2[.]com[.]br",
        marca: null,
        aviso: "Aviso",
        criadaEm: new Date(agora - 7200_000),
        expiraEm: new Date(agora - 1800_000),
      },
      {
        analiseId: a3.id,
        clienteId: cliente,
        dominioDesarmado: "ativa[.]com[.]br",
        marca: null,
        aviso: "Aviso",
        criadaEm: new Date(agora - 1000),
        expiraEm: new Date(agora + 60_000),
      },
    ]);

    await aplicarRetencao(db, { dias: 30, agora: () => agora, limitePropostasMural: 1 });
    const aposPrimeiro = await db.select().from(schema.propostasMural);
    expect(aposPrimeiro).toHaveLength(2);

    await aplicarRetencao(db, { dias: 30, agora: () => agora, limitePropostasMural: 10 });
    const aposSegundo = await db.select().from(schema.propostasMural);
    expect(aposSegundo.map((p) => p.analiseId)).toEqual([a3.id]);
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

  it("API-11: GET por id e GET lista devolvem texto: null para análise velha mesmo sem a limpeza ter rodado", async () => {
    const repo = criarRepositorio(db);
    const cliente = randomUUID();
    const agora = Date.now();
    const velha = await repo.criar(cliente, nova());
    const recente = await repo.criar(cliente, nova());
    await envelhecer(velha.id, 40, agora);
    await envelhecer(recente.id, 5, agora);
    const app = await buildApp({
      config: carregarConfig({}),
      logger: false,
      registrarRotas: (x) =>
        registrarRotasAnalises(x, {
          repo,
          analisador: new AnalisadorFalso(),
          retencaoTextoDias: 30,
          agora: () => agora,
        }),
    });
    const headers = { "x-cliente-id": cliente };
    const porId = await app.inject({ method: "GET", url: `/api/analises/${velha.id}`, headers });
    expect(porId.json().texto).toBeNull();
    expect(porId.json().tool_calls).toHaveLength(1);
    const lista = await app.inject({ method: "GET", url: "/api/analises", headers });
    const itens = lista.json().itens as { id: string; texto: string | null }[];
    expect(itens.find((i) => i.id === velha.id)?.texto).toBeNull();
    expect(itens.find((i) => i.id === recente.id)?.texto).toBe("olha https://x.example/a");
  });

  it("API-11: RETENCAO_AGENDADA e AGENT_TIMEOUT_MS vêm do ambiente", () => {
    expect(carregarConfig({}).retencaoAgendada).toBe(true);
    expect(carregarConfig({ RETENCAO_AGENDADA: "false" }).retencaoAgendada).toBe(false);
    expect(carregarConfig({}).agentTimeoutMs).toBe(20_000);
    expect(carregarConfig({ AGENT_TIMEOUT_MS: "5000" }).agentTimeoutMs).toBe(5000);
  });

  it("API-11: limpeza agendada roda ao iniciar e a cada 24 h, e para ao ser desligada", async () => {
    vi.useFakeTimers();
    try {
      const executar = vi.fn().mockResolvedValue(0);
      const { parar } = agendarRetencao(executar);
      expect(executar).toHaveBeenCalledTimes(1);
      await vi.advanceTimersByTimeAsync(DIA);
      expect(executar).toHaveBeenCalledTimes(2);
      await vi.advanceTimersByTimeAsync(DIA);
      expect(executar).toHaveBeenCalledTimes(3);
      parar();
      await vi.advanceTimersByTimeAsync(DIA);
      expect(executar).toHaveBeenCalledTimes(3);
    } finally {
      vi.useRealTimers();
    }
  });

  it("API-11: falha na limpeza agendada é reportada e não derruba o agendamento", async () => {
    vi.useFakeTimers();
    try {
      const falhas: unknown[] = [];
      const executar = vi.fn().mockRejectedValue(new Error("banco fora"));
      const { parar } = agendarRetencao(executar, { aoFalhar: (e) => falhas.push(e) });
      await vi.advanceTimersByTimeAsync(DIA);
      expect(executar).toHaveBeenCalledTimes(2);
      expect(falhas).toHaveLength(2);
      parar();
    } finally {
      vi.useRealTimers();
    }
  });
});
