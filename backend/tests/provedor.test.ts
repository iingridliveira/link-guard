import { describe, expect, it } from "vitest";
import { AnalisadorAgente, lerPromptSistema } from "../src/agent/analisador-agente.js";
import { AnalisadorIndisponivel } from "../src/agent/porta.js";
import { escolherAnalisador } from "../src/agent/provedor.js";
import { carregarConfig } from "../src/config.js";

describe("escolha do provedor (S2-fix-4, S3d)", () => {
  it("AGENTS.md regra 5: LLM_PROVIDER=falso é recusado em produção com mensagem clara", () => {
    expect(() => escolherAnalisador({ LLM_PROVIDER: "falso", NODE_ENV: "production" })).toThrow(
      /LLM_PROVIDER=falso.*produção/,
    );
  });

  it("AGENTS.md regra 5: LLM_PROVIDER=falso funciona fora de produção, passando pelo loop", () => {
    expect(escolherAnalisador({ LLM_PROVIDER: "falso", NODE_ENV: "development" })).toBeInstanceOf(
      AnalisadorAgente,
    );
    expect(escolherAnalisador({ LLM_PROVIDER: "falso" })).toBeInstanceOf(AnalisadorAgente);
  });

  it("AG-12: LLM_PROVIDER=gemini com GEMINI_API_KEY devolve o analisador real", () => {
    expect(
      escolherAnalisador({ LLM_PROVIDER: "gemini", GEMINI_API_KEY: "chave-de-teste" }),
    ).toBeInstanceOf(AnalisadorAgente);
  });

  it("AG-12: LLM_PROVIDER=gemini sem GEMINI_API_KEY falha com mensagem clara", () => {
    expect(() => escolherAnalisador({ LLM_PROVIDER: "gemini" })).toThrow(/GEMINI_API_KEY/);
  });

  it("AGENTS.md regra 5: sem provedor real, devolve o AnalisadorIndisponivel (inclusive em produção)", () => {
    expect(escolherAnalisador({ NODE_ENV: "production" })).toBeInstanceOf(AnalisadorIndisponivel);
  });

  it("AG-12: modelo e limite de iterações vêm do env, com padrões", () => {
    expect(carregarConfig({})).toMatchObject({
      llmModelo: "gemini-3.8-flash",
      agentMaxIteracoes: 8,
    });
    expect(carregarConfig({ LLM_MODEL: "outro", AGENT_MAX_ITERATIONS: "3" })).toMatchObject({
      llmModelo: "outro",
      agentMaxIteracoes: 3,
    });
  });

  it("AG-12: o prompt de sistema é lido de arquivo e cobre as regras de segurança", () => {
    const prompt = lerPromptSistema();
    expect(prompt).toContain("registrar_veredito");
    expect(prompt).toContain("dados_nao_confiaveis");
    expect(prompt).toContain("refused");
  });
});
