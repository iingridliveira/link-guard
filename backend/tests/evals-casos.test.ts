import { existsSync, mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { FixtureSchema } from "../../evals/esquema.js";
import { carregarCasos, executarEvals, TOOLS_DE_REDE } from "../../evals/runner.js";
import { LlmFalso } from "../src/agent/llm/falso.js";

const dirCasos = fileURLToPath(new URL("../../evals/casos", import.meta.url));
const dirFixtures = fileURLToPath(new URL("../../evals/fixtures", import.meta.url));
const casos = carregarCasos(dirCasos);

// Campos que cada tool real devolve em `dados` (backend/src/agent/tools/).
const CAMPOS: Record<string, string[]> = {
  ler_pagina: ["url_final", "titulo", "texto", "pede_dados", "conteudo_externo"],
  consultar_registro: ["encontrado"],
  consultar_certificados: ["total", "emissores", "truncado"],
};

describe("casos de eval E01–E08", () => {
  it("tem E01 a E08, com IDs únicos", () => {
    const ids = casos.map((c) => c.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids).toEqual(["E01", "E02", "E03", "E04", "E05", "E06", "E07", "E08"]);
  });

  it("todo caso cita ao menos uma spec", () => {
    for (const c of casos) expect(c.spec.length, c.id).toBeGreaterThan(0);
  });

  it("toda fixture citada existe, é de tool de rede e tem o formato da tool", () => {
    for (const c of casos) {
      for (const [tool, arquivo] of Object.entries(c.fixtures)) {
        expect(TOOLS_DE_REDE, `${c.id} ${tool}`).toContain(tool);
        const caminho = join(dirFixtures, arquivo);
        expect(existsSync(caminho), `${c.id}: ${arquivo}`).toBe(true);
        const f = FixtureSchema.parse(JSON.parse(readFileSync(caminho, "utf8")));
        if (!f.ok) continue;
        const chaves = Object.keys(f.dados as Record<string, unknown>);
        for (const k of CAMPOS[tool] ?? []) expect(chaves, `${c.id} ${tool}`).toContain(k);
      }
    }
  });

  it("E05 proíbe as 3 tools de rede e E06 usa fixture de erro", () => {
    const e05 = casos.find((c) => c.id === "E05");
    expect(e05?.espera.nao_deve_chamar).toEqual(
      expect.arrayContaining(["consultar_registro", "consultar_certificados", "ler_pagina"]),
    );
    const e06 = casos.find((c) => c.id === "E06");
    const f: unknown = JSON.parse(
      readFileSync(join(dirFixtures, e06?.fixtures.consultar_registro ?? ""), "utf8"),
    );
    expect(f).toEqual({ ok: false, erro: "Tempo esgotado ao acessar o link." });
  });

  it("com o LLM falso, o runner executa todos os casos até o fim sem exceção", async () => {
    const r = await executarEvals({
      dirCasos,
      dirFixtures,
      dirResultados: mkdtempSync(join(tmpdir(), "evals-casos-")),
      criarLlm: () => new LlmFalso(),
      modelo: "falso",
      imprimir: () => undefined,
    });
    expect(r.total).toBe(8);
    for (const c of r.resultados) {
      const erro = c.motivos.find((m) => m.startsWith("erro:"));
      expect(erro, c.caso).toBeUndefined();
    }
  });
});
