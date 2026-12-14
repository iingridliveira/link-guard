import { z } from "zod";

const EnvSchema = z.object({
  PORT: z.coerce.number().int().min(1).max(65535).default(3333),
  HOST: z.string().min(1).default("0.0.0.0"),
  // Origens permitidas no CORS, separadas por vírgula.
  CORS_ORIGENS: z.string().default("http://localhost:5173"),
  // API-10: análises por minuto por IP e total por dia (todos os clientes).
  LIMITE_POR_IP_MIN: z.coerce.number().int().min(1).default(20),
  TETO_DIARIO: z.coerce.number().int().min(1).default(1000),
  // API-11: dias até apagar o texto das análises.
  RETENCAO_TEXTO_DIAS: z.coerce.number().int().min(1).default(30),
  // false desliga a limpeza agendada (ao iniciar e a cada 24 h); o script `retencao` segue disponível.
  RETENCAO_AGENDADA: z
    .enum(["true", "false"])
    .default("true")
    .transform((v) => v === "true"),
  // API-06: tempo máximo de uma análise antes de virar 503 LLM_INDISPONIVEL.
  AGENT_TIMEOUT_MS: z.coerce.number().int().min(1).default(20_000),
  // AG-12: modelo do provedor e AG-02: limite de iterações do loop do agente.
  // Sem LLM_MODEL (ou vazio, como no .env.example), o padrão depende do provedor (MODELO_PADRAO).
  LLM_MODEL: z.preprocess((v) => (v === "" ? undefined : v), z.string().min(1).optional()),
  AGENT_MAX_ITERATIONS: z.coerce.number().int().min(1).max(50).default(8),
  // Saltos de proxy confiáveis à frente do backend (0 = desligado: X-Forwarded-For é ignorado).
  TRUST_PROXY: z.coerce.number().int().min(0).default(0),
  // S7b: mural público (opt-in). Desligado por padrão: as rotas /api/mural* nem são registradas.
  MURAL_HABILITADO: z
    .enum(["true", "false"])
    .default("false")
    .transform((v) => v === "true"),
});

/** Modelo padrão por LLM_PROVIDER (ADR-0002); provedor desconhecido ou ausente usa o do Gemini. */
const MODELO_PADRAO: Record<string, string> = {
  gemini: "gemini-3.8-flash",
  anthropic: "claude-haiku-5-5",
};

export interface Config {
  porta: number;
  host: string;
  corsOrigens: string[];
  limitePorIpMin: number;
  tetoDiario: number;
  retencaoTextoDias: number;
  retencaoAgendada: boolean;
  agentTimeoutMs: number;
  trustProxy: number;
  muralHabilitado: boolean;
  llmModelo: string;
  agentMaxIteracoes: number;
}

export function carregarConfig(env: Record<string, string | undefined> = process.env): Config {
  const e = EnvSchema.parse(env);
  return {
    porta: e.PORT,
    host: e.HOST,
    corsOrigens: e.CORS_ORIGENS.split(",")
      .map((o) => o.trim())
      .filter((o) => o.length > 0),
    limitePorIpMin: e.LIMITE_POR_IP_MIN,
    tetoDiario: e.TETO_DIARIO,
    retencaoTextoDias: e.RETENCAO_TEXTO_DIAS,
    retencaoAgendada: e.RETENCAO_AGENDADA,
    agentTimeoutMs: e.AGENT_TIMEOUT_MS,
    trustProxy: e.TRUST_PROXY,
    muralHabilitado: e.MURAL_HABILITADO,
    llmModelo:
      e.LLM_MODEL ??
      (env.LLM_PROVIDER && Object.hasOwn(MODELO_PADRAO, env.LLM_PROVIDER)
        ? MODELO_PADRAO[env.LLM_PROVIDER]
        : MODELO_PADRAO.gemini) ??
      "gemini-3.8-flash",
    agentMaxIteracoes: e.AGENT_MAX_ITERATIONS,
  };
}
