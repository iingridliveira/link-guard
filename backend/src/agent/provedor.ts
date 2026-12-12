import { AnalisadorFalso, AnalisadorIndisponivel, type Analisador } from "./porta.js";

/** Sem agente real até o S3: só o provedor "falso" analisa, e nunca em produção. */
export function escolherAnalisador(
  env: Record<string, string | undefined> = process.env,
): Analisador {
  if (env.LLM_PROVIDER === "falso") {
    if (env.NODE_ENV === "production") {
      throw new Error(
        "LLM_PROVIDER=falso não pode ser usado em produção (NODE_ENV=production): ele devolve vereditos fixos. Configure um provedor real.",
      );
    }
    return new AnalisadorFalso();
  }
  return new AnalisadorIndisponivel();
}
