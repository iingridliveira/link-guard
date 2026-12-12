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

describe("custo (AG-11)", () => {
  it("AG-11: calcula o custo em US$ por 1M de tokens", () => {
    expect(custoUsd("gemini-3.8-flash", 1_000_000, 1_000_000)).toBeCloseTo(4.5, 10);
    expect(custoUsd("gemini-3.8-flash", 2000, 500)).toBeCloseTo(0.0015 + 0.001875, 10);
  });

  it("AG-11: modelo desconhecido tem custo 0 e não lança", () => {
    expect(custoUsd("modelo-que-nao-existe", 1000, 1000)).toBe(0);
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

describe("LLM falso (AG-11, AG-14)", () => {
  const base = { sistema: "s", tools: [definicaoDaTool(tool)] };

  it("AG-11: segue o roteiro na ordem e informa tokens fixos", async () => {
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

  it("AG-11: roteiro esgotado falha com erro claro", async () => {
    const llm = new LlmFalso([]);
    await expect(llm.gerar({ ...base, mensagens: [] })).rejects.toThrow(/roteiro/);
  });

  it("AG-14: sem roteiro, chama registrar_veredito com veredito determinístico", async () => {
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
