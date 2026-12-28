import { analyzeUrlForAgent } from "@link-guard/analyzer";
import { z } from "zod";
import type { Tool } from "../tipos.js";

const MAX_STRING = 2048; // o resultado vai para o contexto do LLM (AG-10)

const Parametros = z.object({
  url: z.string().min(1).describe("URL completa a analisar, com http:// ou https://."),
});

function cortar(valor: unknown): unknown {
  if (typeof valor === "string")
    return valor.length > MAX_STRING ? valor.slice(0, MAX_STRING) : valor;
  if (Array.isArray(valor)) return valor.map(cortar);
  if (valor !== null && typeof valor === "object") {
    return Object.fromEntries(Object.entries(valor).map(([k, v]) => [k, cortar(v)]));
  }
  return valor;
}

export const analisarUrl: Tool<typeof Parametros> = {
  name: "analisar_url",
  description:
    "Analisa uma URL com as regras locais de detecção (marca imitada, TLD suspeito, homógrafo, domínio oficial). Use sempre na URL principal, copiada exatamente como veio, antes de concluir. Devolve classificação, pontuação, motivos, host e domínios oficiais da marca imitada.",
  parametros: Parametros,
  executar: ({ url }) => {
    try {
      const u = new URL(url);
      if (u.protocol !== "http:" && u.protocol !== "https:") {
        return Promise.resolve({ ok: false, erro: "URL inválida: use http:// ou https://" });
      }
      return Promise.resolve({ ok: true, dados: cortar(analyzeUrlForAgent(url)) });
    } catch {
      return Promise.resolve({ ok: false, erro: "URL inválida" });
    }
  },
};
