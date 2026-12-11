#!/usr/bin/env node
// ADR-0001: chave de API e SDK de LLM só no backend.
// Varre packages/analyzer/, extension/ e web/ (os que existirem) e falha se encontrar import de SDK de LLM
// ou texto no padrão *_API_KEY. Uso: node scripts/check-sem-segredos-no-front.mjs
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

export const DIRS_PADRAO = ["packages/analyzer", "extension", "web"];

const SDKS = ["@google/genai", "openai", "@anthropic-ai/sdk"];
const IGNORAR = new Set(["node_modules", "dist", "coverage", "playwright-report", ".vite"]);
const EXTENSOES = /\.(?:[cm]?[jt]sx?|html|json|vue|svelte)$/i;

const escapar = (s) => s.replace(/[.*+?^${}()|[\]\\/]/g, "\\$&");
const especificadores = SDKS.map(escapar).join("|");
// from "x" | import "x" | import("x") | require("x"), aceitando subcaminho (x/...).
const RE_SDK = new RegExp(
  `(?:\\bfrom\\s*|\\bimport\\s*\\(?\\s*|\\brequire\\s*\\(\\s*)["'\`](${especificadores})(?:/[^"'\`]*)?["'\`]`,
);
const RE_CHAVE = /\b[A-Z][A-Z0-9_]*_API_KEY\b/;

function* arquivos(dir) {
  for (const nome of readdirSync(dir)) {
    if (IGNORAR.has(nome)) continue;
    const caminho = join(dir, nome);
    const st = statSync(caminho);
    if (st.isDirectory()) yield* arquivos(caminho);
    else if (EXTENSOES.test(nome)) yield caminho;
  }
}

/**
 * @param {string} raiz
 * @param {string[]} [dirs]
 * @returns {{ arquivo: string, linha: number, motivo: string }[]}
 */
export function varrer(raiz, dirs = DIRS_PADRAO) {
  const achados = [];
  for (const d of dirs) {
    const base = join(raiz, d);
    if (!existsSync(base) || !statSync(base).isDirectory()) continue;
    for (const caminho of arquivos(base)) {
      const linhas = readFileSync(caminho, "utf8").split(/\r?\n/);
      linhas.forEach((texto, i) => {
        const sdk = RE_SDK.exec(texto);
        if (sdk) {
          achados.push({
            arquivo: relative(raiz, caminho),
            linha: i + 1,
            motivo: `import de SDK de LLM (${sdk[1]})`,
          });
        }
        const chave = RE_CHAVE.exec(texto);
        if (chave) {
          achados.push({
            arquivo: relative(raiz, caminho),
            linha: i + 1,
            motivo: `referência a chave de API (${chave[0]})`,
          });
        }
      });
    }
  }
  return achados;
}

const executadoDireto =
  process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (executadoDireto) {
  const raiz = resolve(fileURLToPath(import.meta.url), "..", "..");
  const achados = varrer(raiz);
  if (achados.length > 0) {
    console.error("Segredo ou SDK de LLM no frontend (ADR-0001):");
    for (const a of achados) console.error(`  ${a.arquivo}:${a.linha}  ${a.motivo}`);
    process.exit(1);
  }
  console.log(`OK: nenhum SDK de LLM nem *_API_KEY em ${DIRS_PADRAO.join(", ")}.`);
}
