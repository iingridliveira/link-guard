import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    // As tarifas do ambiente têm precedência sobre a tabela (precos.ts): com elas exportadas, os testes de
    // custo quebravam. Vazio = sem tarifa; quem testa a precedência define as suas.
    env: { LLM_PRECO_ENTRADA_USD_1M: "", LLM_PRECO_SAIDA_USD_1M: "" },
  },
});
