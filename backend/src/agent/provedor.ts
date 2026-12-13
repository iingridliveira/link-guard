import { carregarConfig } from "../config.js";
import { AnalisadorAgente } from "./analisador-agente.js";
import { criarAdaptadorAnthropic } from "./llm/anthropic.js";
import { criarAdaptadorGemini } from "./llm/gemini.js";
import { LlmFalso } from "./llm/falso.js";
import { AnalisadorIndisponivel, type Analisador } from "./porta.js";

/** AG-12: provedor e modelo por env. Sem provedor reconhecido, toda análise responde 503. */
export function escolherAnalisador(
  env: Record<string, string | undefined> = process.env,
): Analisador {
  const config = carregarConfig(env);
  const { llmModelo: modelo, agentMaxIteracoes: maxIteracoes } = config;

  if (env.LLM_PROVIDER === "falso") {
    if (env.NODE_ENV === "production") {
      throw new Error(
        "LLM_PROVIDER=falso não pode ser usado em produção (NODE_ENV=production): ele devolve vereditos fixos. Configure um provedor real.",
      );
    }
    return new AnalisadorAgente({ criarLlm: () => new LlmFalso(), modelo, maxIteracoes });
  }

  if (env.LLM_PROVIDER === "gemini") {
    const apiKey = env.GEMINI_API_KEY;
    if (!apiKey) {
      throw new Error("LLM_PROVIDER=gemini exige GEMINI_API_KEY.");
    }
    return new AnalisadorAgente({
      criarLlm: () => criarAdaptadorGemini({ apiKey, modelo }),
      modelo,
      maxIteracoes,
    });
  }

  if (env.LLM_PROVIDER === "anthropic") {
    const apiKey = env.ANTHROPIC_API_KEY;
    if (!apiKey) {
      throw new Error("LLM_PROVIDER=anthropic exige ANTHROPIC_API_KEY.");
    }
    const baseUrl = validarBaseUrl(env.ANTHROPIC_BASE_URL);
    return new AnalisadorAgente({
      criarLlm: () => criarAdaptadorAnthropic({ apiKey, modelo, baseUrl }),
      modelo,
      maxIteracoes,
    });
  }

  return new AnalisadorIndisponivel();
}

const HOSTS_LOCAIS = new Set(["localhost", "127.0.0.1", "[::1]"]);

/** `ANTHROPIC_BASE_URL` leva as mensagens dos usuários: só https (http apenas para um proxy local). */
export function validarBaseUrl(valor: string | undefined): string | undefined {
  if (!valor) return undefined;
  const url = URL.canParse(valor) ? new URL(valor) : null;
  const ok =
    url &&
    (url.protocol === "https:" || (url.protocol === "http:" && HOSTS_LOCAIS.has(url.hostname)));
  if (!ok)
    throw new Error("ANTHROPIC_BASE_URL precisa começar com https:// (http:// só para localhost).");
  return valor;
}
