import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

interface Achado {
  arquivo: string;
  linha: number;
  motivo: string;
}

type Varrer = (raiz: string, dirs?: string[]) => Achado[];

// Import dinâmico com caminho em variável: o script é .mjs sem declaração de tipos.
const caminhoScript = new URL("../scripts/check-sem-segredos-no-front.mjs", import.meta.url).href;

async function carregarVarrer(): Promise<Varrer> {
  const mod = (await import(caminhoScript)) as { varrer: Varrer };
  return mod.varrer;
}

describe("check-sem-segredos-no-front (ADR-0001)", () => {
  let raiz: string;

  beforeEach(() => {
    raiz = mkdtempSync(join(tmpdir(), "lg-segredos-"));
  });

  afterEach(() => {
    rmSync(raiz, { recursive: true, force: true });
  });

  function escrever(rel: string, conteudo: string): void {
    const caminho = join(raiz, rel);
    mkdirSync(join(caminho, ".."), { recursive: true });
    writeFileSync(caminho, conteudo);
  }

  it("não acusa nada em código limpo", async () => {
    const varrer = await carregarVarrer();
    escrever(
      "packages/analyzer/src/ok.ts",
      'import { x } from "./y";\nconst url = import.meta.env.VITE_API_URL;\n',
    );
    escrever("web/src/App.tsx", "export const App = () => null;\n");
    expect(varrer(raiz)).toEqual([]);
  });

  it("acusa import de SDK de LLM com arquivo e linha", async () => {
    const varrer = await carregarVarrer();
    escrever("web/src/a.ts", '// ok\nimport { GoogleGenAI } from "@google/genai";\n');
    escrever("extension/b.ts", 'import OpenAI from "openai";\n');
    escrever("packages/analyzer/src/c.ts", 'const sdk = require("@anthropic-ai/sdk");\n');
    escrever("packages/analyzer/src/d.ts", 'const m = await import("openai/resources");\n');
    const achados = varrer(raiz);
    const resumo = achados.map((a) => `${a.arquivo.replace(/\\/g, "/")}:${a.linha}`).sort();
    expect(resumo).toEqual([
      "extension/b.ts:1",
      "packages/analyzer/src/c.ts:1",
      "packages/analyzer/src/d.ts:1",
      "web/src/a.ts:2",
    ]);
  });

  it("acusa texto com padrão *_API_KEY", async () => {
    const varrer = await carregarVarrer();
    escrever("web/src/env.ts", "\n\nconst k = import.meta.env.GEMINI_API_KEY;\n");
    escrever("packages/analyzer/src/x.js", "const k = process.env.OPENAI_API_KEY;\n");
    const achados = varrer(raiz);
    expect(achados).toHaveLength(2);
    const web = achados.find((a) => a.arquivo.includes("env.ts"));
    expect(web?.linha).toBe(3);
  });

  it("ignora node_modules e dist e diretórios que não existem", async () => {
    const varrer = await carregarVarrer();
    escrever("web/node_modules/pkg/index.js", 'import "openai";\n');
    escrever("extension/dist/bundle.js", "GEMINI_API_KEY\n");
    expect(varrer(raiz)).toEqual([]);
  });

  it("não acusa pacotes com nome parecido", async () => {
    const varrer = await carregarVarrer();
    escrever(
      "packages/analyzer/src/ok.ts",
      'import x from "openai-like";\nimport y from "@google/genai-foo";\n',
    );
    expect(varrer(raiz)).toEqual([]);
  });
});
