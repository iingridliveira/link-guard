/** US$ por 1 milhão de tokens. Modelo fora da tabela custa 0 (AG-11). */
export const PRECOS_USD_POR_MILHAO: Record<string, { entrada: number; saida: number }> = {
  "gemini-3.8-flash": { entrada: 0.75, saida: 3.75 },
};

export function custoUsd(modelo: string, tokensEntrada: number, tokensSaida: number): number {
  const preco = Object.hasOwn(PRECOS_USD_POR_MILHAO, modelo)
    ? PRECOS_USD_POR_MILHAO[modelo]
    : undefined;
  if (!preco) return 0;
  return (tokensEntrada * preco.entrada + tokensSaida * preco.saida) / 1_000_000;
}
