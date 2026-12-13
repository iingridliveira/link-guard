import { describe, expect, it, vi } from "vitest";
import { AnalisadorAgente, lerPromptSistema } from "../src/agent/analisador-agente.js";
import * as loop from "../src/agent/loop.js";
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

  it("AG-02: AGENT_MAX_ITERATIONS do env chega ao loop pelo provedor", async () => {
    const espiao = vi.spyOn(loop, "executarAgente");
    const analisador = escolherAnalisador({ LLM_PROVIDER: "falso", AGENT_MAX_ITERATIONS: "3" });
    await analisador.analisar({
      texto: "veja https://www.gov.br/",
      url: "https://www.gov.br/",
      outrasUrls: 0,
      signal: new AbortController().signal,
    });
    expect(espiao).toHaveBeenCalledTimes(1);
    expect(espiao.mock.calls[0]?.[1]).toMatchObject({ maxIteracoes: 3 });
    espiao.mockRestore();
  });

  it("AG-12: o prompt de sistema é lido de arquivo e cobre as regras de segurança", () => {
    const prompt = lerPromptSistema();
    expect(prompt).toContain("registrar_veredito");
    expect(prompt).toContain("dados_nao_confiaveis");
    expect(prompt).toContain("refused");
  });
});

describe("AG-12: LLM_MODEL vazio (como no .env.example)", () => {
  it("AG-12: LLM_MODEL vazio usa o padrão do provedor", () => {
    expect(carregarConfig({ LLM_PROVIDER: "anthropic", LLM_MODEL: "" }).llmModelo).toBe(
      "claude-haiku-5-5",
    );
    expect(carregarConfig({ LLM_PROVIDER: "gemini", LLM_MODEL: "" }).llmModelo).toBe(
      "gemini-3.8-flash",
    );
  });
});
