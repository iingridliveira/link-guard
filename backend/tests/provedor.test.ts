import { describe, expect, it } from "vitest";
import { AnalisadorFalso, AnalisadorIndisponivel } from "../src/agent/porta.js";
import { escolherAnalisador } from "../src/agent/provedor.js";

describe("escolha do provedor (S2-fix-4)", () => {
  it("AGENTS.md regra 5: LLM_PROVIDER=falso é recusado em produção com mensagem clara", () => {
    expect(() => escolherAnalisador({ LLM_PROVIDER: "falso", NODE_ENV: "production" })).toThrow(
      /LLM_PROVIDER=falso.*produção/,
    );
  });

  it("AGENTS.md regra 5: LLM_PROVIDER=falso funciona fora de produção", () => {
    expect(escolherAnalisador({ LLM_PROVIDER: "falso", NODE_ENV: "development" })).toBeInstanceOf(
      AnalisadorFalso,
    );
    expect(escolherAnalisador({ LLM_PROVIDER: "falso" })).toBeInstanceOf(AnalisadorFalso);
  });

  it("AGENTS.md regra 5: sem provedor real, devolve o AnalisadorIndisponivel (inclusive em produção)", () => {
    expect(escolherAnalisador({ NODE_ENV: "production" })).toBeInstanceOf(AnalisadorIndisponivel);
  });
});
