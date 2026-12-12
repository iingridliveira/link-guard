import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { eq } from "drizzle-orm";
import { migrate } from "drizzle-orm/pglite/migrator";
import { fileURLToPath } from "node:url";
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { criarRepositorio, type NovaAnalise, type Repositorio } from "../src/db/repositorio.js";
import * as schema from "../src/db/schema.js";

let pg: PGlite;
let repo: Repositorio;
let db: ReturnType<typeof drizzle<typeof schema>>;

beforeAll(async () => {
  pg = new PGlite();
  db = drizzle(pg, { schema });
  await migrate(db, { migrationsFolder: fileURLToPath(new URL("../drizzle", import.meta.url)) });
  repo = criarRepositorio(db);
});

afterAll(async () => {
  await pg.close();
});

function nova(sobrescrever: Partial<NovaAnalise> = {}): NovaAnalise {
  return {
    texto: "olhe https://banco-falso.example/login",
    url_analisada: "https://banco-falso.example/login",
    outras_urls: 0,
    veredito: {
      classificacao: "dangerous",
      confianca: 0.9,
      marca_imitada: "Banco X",
      motivos: ["Domínio imita a marca"],
      recomendacao: "Não clique.",
      sinais_de_manipulacao: true,
    },
    tokens_entrada: 100,
    tokens_saida: 50,
    custo_usd: 0.0012,
    latencia_ms: 1234,
    tool_calls: [
      {
        ordem: 2,
        tool: "rdap",
        argumentos: { dominio: "banco-falso.example" },
        resultado_resumo: "criado há 2 dias",
        ok: true,
        latencia_ms: 80,
      },
      {
        ordem: 1,
        tool: "regras",
        argumentos: { url: "https://banco-falso.example/login" },
        resultado_resumo: "score alto",
        ok: false,
        latencia_ms: 5,
      },
    ],
    ...sobrescrever,
  };
}

describe("repositório de análises", () => {
  it("HI-01: persiste a análise e os tool calls numa transação e devolve o contrato do api.md", async () => {
    const cliente = randomUUID();
    const criada = await repo.criar(cliente, nova());
    const lida = await repo.buscar(cliente, criada.id);
    expect(lida).toEqual(criada);
    expect(lida?.texto).toContain("banco-falso");
    expect(lida?.veredito.motivos).toEqual(["Domínio imita a marca"]);
    expect(lida?.custo_usd).toBeCloseTo(0.0012);
    expect(lida?.tool_calls.map((c) => c.ordem)).toEqual([1, 2]);
    expect(lida?.tool_calls[1]?.argumentos).toEqual({ dominio: "banco-falso.example" });
    expect(new Date(criada.criada_em).toISOString()).toBe(criada.criada_em);
  });

  it("HI-01: se um tool call falha, nada é gravado (transação)", async () => {
    const cliente = randomUUID();
    const ruim = nova({
      tool_calls: [
        { ordem: 1, tool: "a", argumentos: null, resultado_resumo: "x", ok: true, latencia_ms: 1 },
        // tool null viola NOT NULL
        {
          ordem: 2,
          tool: null as unknown as string,
          argumentos: null,
          resultado_resumo: "y",
          ok: true,
          latencia_ms: 1,
        },
      ],
    });
    await expect(repo.criar(cliente, ruim)).rejects.toThrow();
    expect(await repo.listar(cliente)).toEqual([]);
  });

  it("HI-02: lista do mais recente para o mais antigo, só do cliente, até 50", async () => {
    const cliente = randomUUID();
    const outro = randomUUID();
    const base = Date.parse("2026-12-01T12:00:00Z");
    for (let i = 0; i < 55; i++) {
      const criada = await repo.criar(
        cliente,
        nova({ url_analisada: `https://e.example/${i}`, tool_calls: [] }),
      );
      // criada_em explícito e distinto: sem empates, a ordem do teste é determinística
      await db
        .update(schema.analises)
        .set({ criadaEm: new Date(base + i * 1000) })
        .where(eq(schema.analises.id, criada.id));
    }
    await repo.criar(outro, nova());
    const itens = await repo.listar(cliente);
    expect(itens).toHaveLength(50);
    expect(itens[0]?.url_analisada).toBe("https://e.example/54");
    const datas = itens.map((i) => i.criada_em);
    expect([...datas].sort().reverse()).toEqual(datas);
  });

  it("API-03: buscar com outro cliente devolve null, igual a id inexistente", async () => {
    const dono = randomUUID();
    const criada = await repo.criar(dono, nova());
    expect(await repo.buscar(randomUUID(), criada.id)).toBeNull();
    expect(await repo.buscar(dono, randomUUID())).toBeNull();
  });

  it("HI-06/API-03: apagar remove análise e tool calls; outro cliente não apaga", async () => {
    const dono = randomUUID();
    const criada = await repo.criar(dono, nova());
    expect(await repo.apagar(randomUUID(), criada.id)).toBe(false);
    expect(await repo.buscar(dono, criada.id)).not.toBeNull();
    expect(await repo.apagar(dono, criada.id)).toBe(true);
    expect(await repo.buscar(dono, criada.id)).toBeNull();
    const restantes = await db.select().from(schema.toolCalls);
    expect(restantes.filter((c) => c.analiseId === criada.id)).toHaveLength(0);
    expect(await repo.apagar(dono, criada.id)).toBe(false);
  });

  it("API-11: texto nulo é aceito e devolvido como null", async () => {
    const cliente = randomUUID();
    const criada = await repo.criar(cliente, nova());
    await pg.query("UPDATE analises SET texto = NULL WHERE id = $1", [criada.id]);
    const lida = await repo.buscar(cliente, criada.id);
    expect(lida?.texto).toBeNull();
    expect(lida?.veredito).toEqual(criada.veredito);
  });
});
