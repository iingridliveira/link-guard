import { describe, expect, it } from "vitest";
import { z } from "zod";
import {
  AdaptadorGemini,
  type ClienteGemini,
  type RespostaGemini,
} from "../../src/agent/llm/gemini.js";
import { definicaoDaTool, type PedidoLLM, type Tool } from "../../src/agent/tipos.js";

type Params = Parameters<ClienteGemini["models"]["generateContent"]>[0];

function clienteFalso(respostas: (RespostaGemini | Error)[]) {
  const chamadas: Params[] = [];
  const cliente: ClienteGemini = {
    models: {
      async generateContent(params) {
        chamadas.push(
          structuredClone({ ...params, config: { ...params.config, abortSignal: undefined } }),
        );
        const r = respostas.shift();
        if (!r) throw new Error("sem resposta roteirizada");
        if (r instanceof Error) throw r;
        return r;
      },
    },
  };
  return { cliente, chamadas };
}

const tool: Tool = {
  name: "buscar_marca",
  description: "Busca a marca no catálogo.",
  parametros: z.object({ nome: z.string() }),
  executar: async (args) => ({ ok: true, dados: args }),
};

function pedido(extra: Partial<PedidoLLM> = {}): PedidoLLM {
  return {
    sistema: "SISTEMA",
    mensagens: [{ papel: "usuario", conteudo: "olá" }],
    tools: [definicaoDaTool(tool)],
    ...extra,
  };
}

describe("adaptador Gemini (AG-01, AG-04, AG-11, AG-15)", () => {
  it("AG-04: converte tools em functionDeclarations e envia sistema e modelo", async () => {
    const { cliente, chamadas } = clienteFalso([
      { candidates: [{ content: { parts: [{ text: "ok" }] } }] },
    ]);
    await new AdaptadorGemini(cliente, "gemini-x").gerar(pedido());
    const [c] = chamadas;
    expect(c?.model).toBe("gemini-x");
    expect(c?.config.systemInstruction).toBe("SISTEMA");
    expect(c?.config.tools[0]?.functionDeclarations).toEqual([
      {
        name: "buscar_marca",
        description: "Busca a marca no catálogo.",
        parametersJsonSchema: expect.objectContaining({
          type: "object",
          properties: { nome: { type: "string" } },
        }),
      },
    ]);
    expect(c?.contents).toEqual([{ role: "user", parts: [{ text: "olá" }] }]);
  });

  it("API-06: pede raciocínio curto (low por padrão, LLM_THINKING muda) para caber nos 20 s", async () => {
    const antes = process.env.LLM_THINKING;
    try {
      delete process.env.LLM_THINKING;
      const a = clienteFalso([{ candidates: [{ content: { parts: [{ text: "ok" }] } }] }]);
      await new AdaptadorGemini(a.cliente, "gemini-x").gerar(pedido());
      expect(a.chamadas[0]?.config.thinkingConfig).toEqual({ thinkingLevel: "low" });
      process.env.LLM_THINKING = "minimal";
      const b = clienteFalso([{ candidates: [{ content: { parts: [{ text: "ok" }] } }] }]);
      await new AdaptadorGemini(b.cliente, "gemini-x").gerar(pedido());
      expect(b.chamadas[0]?.config.thinkingConfig).toEqual({ thinkingLevel: "minimal" });
    } finally {
      if (antes === undefined) delete process.env.LLM_THINKING;
      else process.env.LLM_THINKING = antes;
    }
  });

  it("AG-11: lê function calls, texto e tokens do usageMetadata", async () => {
    const { cliente } = clienteFalso([
      {
        candidates: [
          {
            content: {
              parts: [
                { text: "pensando", thought: true },
                { text: "vou checar" },
                { functionCall: { name: "buscar_marca", args: { nome: "Nubank" } } },
              ],
            },
          },
        ],
        usageMetadata: { promptTokenCount: 120, candidatesTokenCount: 30, thoughtsTokenCount: 10 },
      },
    ]);
    const r = await new AdaptadorGemini(cliente, "m").gerar(pedido());
    expect(r.texto).toBe("vou checar");
    expect(r.chamadas).toHaveLength(1);
    expect(r.chamadas[0]).toMatchObject({ nome: "buscar_marca", argumentos: { nome: "Nubank" } });
    expect(r.chamadas[0]?.id).toBeTruthy();
    expect(r.tokens_entrada).toBe(120);
    expect(r.tokens_saida).toBe(40);
  });

  it("AG-11: sem usageMetadata os tokens são 0", async () => {
    const { cliente } = clienteFalso([{}]);
    const r = await new AdaptadorGemini(cliente, "m").gerar(pedido());
    expect(r).toEqual({ texto: "", chamadas: [], tokens_entrada: 0, tokens_saida: 0 });
  });

  it("AG-01: devolve a thoughtSignature e agrupa respostas de tools no turno seguinte", async () => {
    const { cliente, chamadas } = clienteFalso([
      {
        candidates: [
          {
            content: {
              parts: [
                {
                  functionCall: { name: "buscar_marca", args: { nome: "A" } },
                  thoughtSignature: "sig",
                },
                { functionCall: { name: "buscar_marca", args: { nome: "B" } } },
              ],
            },
          },
        ],
      },
      { candidates: [{ content: { parts: [{ text: "fim" }] } }] },
    ]);
    const adaptador = new AdaptadorGemini(cliente, "m");
    const primeira = await adaptador.gerar(pedido());
    const [a, b] = primeira.chamadas;
    if (!a || !b) throw new Error("esperava duas chamadas");
    await adaptador.gerar(
      pedido({
        mensagens: [
          { papel: "usuario", conteudo: "olá" },
          { papel: "assistente", conteudo: "", chamadas: primeira.chamadas },
          { papel: "tool", chamadaId: a.id, nome: "buscar_marca", conteudo: "RA" },
          { papel: "tool", chamadaId: b.id, nome: "buscar_marca", conteudo: "RB" },
        ],
      }),
    );
    const { contents } = chamadas[1] ?? { contents: [] };
    expect(contents).toHaveLength(3);
    expect(contents[1]).toEqual({
      role: "model",
      parts: [
        { functionCall: { name: "buscar_marca", args: { nome: "A" } }, thoughtSignature: "sig" },
        { functionCall: { name: "buscar_marca", args: { nome: "B" } } },
      ],
    });
    expect(contents[2]).toEqual({
      role: "user",
      parts: [
        { functionResponse: { name: "buscar_marca", response: { resultado: "RA" } } },
        { functionResponse: { name: "buscar_marca", response: { resultado: "RB" } } },
      ],
    });
  });

  it("AG-15: erro do SDK (429) é lançado, não engolido", async () => {
    const e429 = Object.assign(new Error("429 RESOURCE_EXHAUSTED"), { status: 429 });
    const { cliente } = clienteFalso([e429]);
    await expect(new AdaptadorGemini(cliente, "m").gerar(pedido())).rejects.toThrow(/429/);
  });
});
