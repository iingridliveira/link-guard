import { describe, expect, it } from "vitest";
import { z } from "zod";
import { LlmFalso } from "../../src/agent/llm/falso.js";
import { custoUsd } from "../../src/agent/llm/precos.js";
import { definicaoDaTool, type Tool } from "../../src/agent/tipos.js";

const tool: Tool = {
  name: "buscar_marca",
  description: "Busca a marca no catálogo.",
  parametros: z.object({ nome: z.string().describe("Nome da marca") }),
  async executar(args) {
    return { ok: true, dados: args };
  },
};

describe("LLM falso sem roteiro (AG-08)", () => {
  it("AG-08: só marca sinais_de_manipulacao quando o roteiro pedir (padrão false)", async () => {
    for (const url of ["https://falso.example/login", "https://www.itau.com.br/"]) {
      const r = await new LlmFalso().gerar({
        sistema: "s",
        mensagens: [{ papel: "usuario", conteudo: `URL principal: ${url}` }],
        tools: [],
        signal: new AbortController().signal,
      });
      expect(
        (r.chamadas[0]?.argumentos as { sinais_de_manipulacao: boolean }).sinais_de_manipulacao,
      ).toBe(false);
    }
  });
});

describe("custo (AG-11)", () => {
  const ate2026 = new Date("2026-12-31T23:59:59-03:00");
  const desde2027 = new Date("2027-01-01T00:00:00-03:00");

  it("AG-11: faixa até 31/12/2026: US$ 0,75 / 3,75 por 1M de tokens", () => {
    expect(custoUsd("gemini-3.8-flash", 1_000_000, 1_000_000, ate2026)).toBeCloseTo(4.5, 10);
    expect(custoUsd("gemini-3.8-flash", 2000, 500, ate2026)).toBeCloseTo(0.0015 + 0.001875, 10);
  });

  it("AG-11: faixa a partir de 01/01/2027: o dobro (1,50 / 7,50)", () => {
    expect(custoUsd("gemini-3.8-flash", 1_000_000, 1_000_000, desde2027)).toBeCloseTo(9, 10);
    expect(custoUsd("gemini-3.8-flash", 2000, 500, new Date("2030-06-01T12:00:00Z"))).toBeCloseTo(
      0.003 + 0.00375,
      10,
    );
  });

  it("AG-11: a virada de faixa dobra o custo exatamente", () => {
    const antes = custoUsd("gemini-3.8-flash", 1_000_000, 1_000_000, ate2026);
    const depois = custoUsd("gemini-3.8-flash", 1_000_000, 1_000_000, desde2027);
    expect(depois).toBeCloseTo(antes * 2, 10);
  });

  it("AG-11: sem data, usa o relógio atual", () => {
    const custo = custoUsd("gemini-3.8-flash", 1_000_000, 0);
    expect([0.75, 1.5]).toContain(Number(custo.toFixed(10)));
  });

  it("AG-11: modelo desconhecido tem custo 0 e não lança", () => {
    expect(custoUsd("modelo-que-nao-existe", 1000, 1000, ate2026)).toBe(0);
  });
});

describe("definição de tool (AG-04)", () => {
  it("AG-04: converte o schema zod em JSON Schema, com name e description", () => {
    const def = definicaoDaTool(tool);
    expect(def.name).toBe("buscar_marca");
    expect(def.description).toBe("Busca a marca no catálogo.");
    expect(def.parametros).toMatchObject({
      type: "object",
      properties: { nome: { type: "string", description: "Nome da marca" } },
      required: ["nome"],
    });
  });
});

describe("LLM falso (AG-01, AG-12)", () => {
  const base = { sistema: "s", tools: [definicaoDaTool(tool)] };

  it("AG-01: segue o roteiro na ordem e informa tokens fixos", async () => {
    const llm = new LlmFalso([
      {
        chamadas: [{ id: "1", nome: "buscar_marca", argumentos: { nome: "x" } }],
        tokens_entrada: 100,
        tokens_saida: 10,
      },
      { texto: "fim", tokens_entrada: 200, tokens_saida: 20 },
    ]);
    const msgs = [{ papel: "usuario" as const, conteudo: "oi" }];
    const r1 = await llm.gerar({ ...base, mensagens: msgs });
    expect(r1.chamadas).toHaveLength(1);
    expect(r1.tokens_entrada).toBe(100);
    const r2 = await llm.gerar({ ...base, mensagens: msgs });
    expect(r2.texto).toBe("fim");
    expect(r2.chamadas).toEqual([]);
    expect(r2.tokens_saida).toBe(20);
  });

  it("AG-01: roteiro esgotado falha com erro claro", async () => {
    const llm = new LlmFalso([]);
    await expect(llm.gerar({ ...base, mensagens: [] })).rejects.toThrow(/roteiro/);
  });

  it("AG-12: sem roteiro, chama registrar_veredito com veredito determinístico", async () => {
    const llm = new LlmFalso();
    const pedido = (url: string) => ({
      ...base,
      mensagens: [{ papel: "usuario" as const, conteudo: `veja ${url}` }],
    });
    const golpe = await llm.gerar(pedido("https://login-falso.example/x"));
    expect(golpe.chamadas[0]?.nome).toBe("registrar_veredito");
    expect(golpe.chamadas[0]?.argumentos).toMatchObject({ classificacao: "dangerous" });
    const ok = await llm.gerar(pedido("https://www.gov.br/"));
    expect(ok.chamadas[0]?.argumentos).toMatchObject({ classificacao: "safe" });
    const deNovo = await llm.gerar(pedido("https://login-falso.example/x"));
    expect(deNovo).toEqual(golpe);
  });
});

describe("AG-11: aviso quando o custo sairia 0", () => {
  it("AG-11: modelo fora da tabela e sem LLM_PRECO_* gera aviso; com as duas variáveis, não", async () => {
    const { avisoDePreco } = await import("../../src/agent/llm/precos.js");
    expect(avisoDePreco("claude-haiku-5-5", {})).toMatch(/custo das análises será 0/);
    expect(
      avisoDePreco("claude-haiku-5-5", {
        LLM_PRECO_ENTRADA_USD_1M: "1",
        LLM_PRECO_SAIDA_USD_1M: "5",
      }),
    ).toBeNull();
    expect(avisoDePreco("claude-haiku-5-5", { LLM_PRECO_ENTRADA_USD_1M: "1" })).toMatch(/juntas/);
    expect(avisoDePreco("gemini-3.8-flash", {})).toBeNull();
  });
});
