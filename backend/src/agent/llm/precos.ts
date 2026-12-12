interface Preco {
  /** US$ por 1 milhão de tokens. */
  entrada: number;
  saida: number;
}

interface Faixa extends Preco {
  /** Início da faixa (inclusive). Sem `desde`, vale desde sempre. */
  desde?: Date;
}

/**
 * US$ por 1 milhão de tokens, por faixa de data (ADR-0002): o `gemini-3.8-flash` dobra em 01/01/2027
 * (horário de Brasília). Faixas em ordem crescente de `desde`. Modelo fora da tabela custa 0 (AG-11).
 */
export const PRECOS_USD_POR_MILHAO: Record<string, Faixa[]> = {
  "gemini-3.8-flash": [
    { entrada: 0.75, saida: 3.75 },
    { desde: new Date("2027-01-01T00:00:00-03:00"), entrada: 1.5, saida: 7.5 },
  ],
};

function precoDoEnv(valor: string | undefined): number | undefined {
  if (valor === undefined || valor.trim() === "") return undefined;
  const n = Number(valor);
  return Number.isFinite(n) && n >= 0 ? n : undefined;
}

/**
 * Custo estimado em US$. `LLM_PRECO_ENTRADA_USD_1M` e `LLM_PRECO_SAIDA_USD_1M` (US$ por 1M de tokens), quando
 * definidos, valem para qualquer modelo e têm precedência sobre a tabela.
 */
export function custoUsd(
  modelo: string,
  tokensEntrada: number,
  tokensSaida: number,
  agora: Date = new Date(),
): number {
  const entradaEnv = precoDoEnv(process.env.LLM_PRECO_ENTRADA_USD_1M);
  const saidaEnv = precoDoEnv(process.env.LLM_PRECO_SAIDA_USD_1M);
  if (entradaEnv !== undefined && saidaEnv !== undefined) {
    return (tokensEntrada * entradaEnv + tokensSaida * saidaEnv) / 1_000_000;
  }
  const faixas = Object.hasOwn(PRECOS_USD_POR_MILHAO, modelo)
    ? PRECOS_USD_POR_MILHAO[modelo]
    : undefined;
  const preco = faixas?.filter((f) => !f.desde || agora >= f.desde).at(-1);
  if (!preco) return 0;
  return (tokensEntrada * preco.entrada + tokensSaida * preco.saida) / 1_000_000;
}
