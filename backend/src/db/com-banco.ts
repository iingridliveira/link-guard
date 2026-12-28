import type { FastifyBaseLogger } from "fastify";
import { ErroApi } from "../erros.js";

/**
 * HI-04: qualquer falha ao falar com o banco vira 503 BANCO_INDISPONIVEL.
 * O log leva só o nome da operação e o código do driver (ex.: ECONNREFUSED, 57P01): a mensagem do erro
 * pode trazer SQL e dados da pessoa.
 */
export async function comBanco<T>(
  log: FastifyBaseLogger,
  operacao: string,
  fn: () => Promise<T>,
): Promise<T> {
  try {
    return await fn();
  } catch (err) {
    if (err instanceof ErroApi) throw err; // ex.: 429 do limitador
    log.error({ operacao, codigoBanco: codigoDoErro(err) }, "falha ao acessar o banco");
    throw new ErroApi(503, "BANCO_INDISPONIVEL");
  }
}

/** Código do próprio erro ou da causa (o Drizzle embrulha o do driver); só o formato de código passa. */
function codigoDoErro(err: unknown): string | undefined {
  for (const e of [err, err instanceof Error ? err.cause : undefined]) {
    const codigo = typeof e === "object" && e !== null && "code" in e ? e.code : undefined;
    if (typeof codigo === "string" && /^[A-Z0-9_]{1,30}$/.test(codigo)) return codigo;
  }
  return undefined;
}
