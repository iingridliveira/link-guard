import { PGlite } from "@electric-sql/pglite";
import { randomUUID } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "../../src/app.js";
import { carregarConfig } from "../../src/config.js";
import { AnalisadorAgente } from "../../src/agent/analisador-agente.js";
import { LlmFalso } from "../../src/agent/llm/falso.js";
import { escolherAnalisador } from "../../src/agent/provedor.js";
import { criarRepositorio } from "../../src/db/repositorio.js";
import * as schema from "../../src/db/schema.js";
import { registrarRotasAnalises } from "../../src/rotas/analises.js";

let pg: PGlite;
let app: Awaited<ReturnType<typeof buildApp>>;

beforeAll(async () => {
  pg = new PGlite();
  const db = drizzle(pg, { schema });
  await migrate(db, { migrationsFolder: fileURLToPath(new URL("../../drizzle", import.meta.url)) });
  const repo = criarRepositorio(db);
  app = await buildApp({
    config: carregarConfig({}),
    logger: false,
    registrarRotas: (a) =>
      registrarRotasAnalises(a, {
        repo,
        analisador: escolherAnalisador({ LLM_PROVIDER: "falso" }),
      }),
  });
});

afterAll(async () => {
  await pg.close();
});

describe("analisador real na API (S3d)", () => {
  it("AG-12: POST /api/analises com LLM_PROVIDER=falso passa pelo loop e grava o registro_veredito", async () => {
    const cliente = randomUUID();
    const res = await app.inject({
      method: "POST",
      url: "/api/analises",
      headers: { "x-cliente-id": cliente },
      payload: { texto: "Seu pix caiu, confirme em https://banco-falso.example/login agora" },
    });
    expect(res.statusCode).toBe(201);
    const criada = res.json();
    expect(criada.veredito.classificacao).toBe("dangerous");
    // Provedor falso não cobra nada: tokens e custo zerados.
    expect([criada.tokens_entrada, criada.tokens_saida, criada.custo_usd]).toEqual([0, 0, 0]);
    const detalhe = await app.inject({
      method: "GET",
      url: `/api/analises/${criada.id}`,
      headers: { "x-cliente-id": cliente },
    });
    expect(detalhe.json().tool_calls.map((t: { tool: string }) => t.tool)).toEqual([
      "analisar_url",
      "registrar_veredito",
    ]);
  });

  it("AG-15: erro do LLM vira erro lançado pelo analisador (a rota responde 503)", async () => {
    const analisador = new AnalisadorAgente({
      criarLlm: () => ({
        gerar: () => Promise.reject(Object.assign(new Error("429"), { status: 429 })),
      }),
      modelo: "m",
    });
    await expect(
      analisador.analisar({
        texto: "x https://a.example",
        url: "https://a.example",
        outrasUrls: 0,
        signal: new AbortController().signal,
      }),
    ).rejects.toThrow("429");
  });

  it("AG-14: só llm/gemini.ts importa @google/genai e só llm/anthropic.ts importa @anthropic-ai/sdk", () => {
    const raiz = fileURLToPath(new URL("../../src/", import.meta.url));
    const arquivos = (readdirSync(raiz, { recursive: true }) as string[]).filter((f) =>
      f.endsWith(".ts"),
    );
    const quemImporta = (pacote: string) =>
      arquivos
        .filter((f) =>
          new RegExp(`from\\s+["']${pacote.replace("/", "\\/")}["']`).test(
            readFileSync(raiz + f, "utf8"),
          ),
        )
        .map((f) => f.replaceAll("\\", "/"));
    expect(quemImporta("@google/genai")).toEqual(["agent/llm/gemini.ts"]);
    expect(quemImporta("@anthropic-ai/sdk")).toEqual(["agent/llm/anthropic.ts"]);
  });

  it("AG-12: o loop usa o LLM injetado e o prompt de sistema do arquivo", async () => {
    let sistema = "";
    const falso = new LlmFalso();
    const analisador = new AnalisadorAgente({
      criarLlm: () => ({
        gerar: (p) => {
          sistema = p.sistema;
          return falso.gerar(p);
        },
      }),
      modelo: "m",
    });
    const r = await analisador.analisar({
      texto: "https://ok.example",
      url: "https://ok.example",
      outrasUrls: 0,
      signal: new AbortController().signal,
    });
    expect(r.veredito.classificacao).toBe("safe");
    expect(sistema).toContain("registrar_veredito");
  });
});
