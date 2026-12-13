import { PGlite } from "@electric-sql/pglite";
import { randomUUID } from "node:crypto";
import { fileURLToPath } from "node:url";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { z } from "zod";
import { buildApp } from "../../src/app.js";
import { carregarConfig } from "../../src/config.js";
import { AnalisadorAgente } from "../../src/agent/analisador-agente.js";
import {
  AdaptadorAnthropic,
  type ClienteAnthropic,
  type RespostaAnthropic,
} from "../../src/agent/llm/anthropic.js";
import { custoUsd } from "../../src/agent/llm/precos.js";
import { escolherAnalisador } from "../../src/agent/provedor.js";
import { definicaoDaTool, type PedidoLLM, type Tool } from "../../src/agent/tipos.js";
import { criarRepositorio } from "../../src/db/repositorio.js";
import * as schema from "../../src/db/schema.js";
import { registrarRotasAnalises } from "../../src/rotas/analises.js";

type Params = Parameters<ClienteAnthropic["messages"]["create"]>[0];

function clienteFalso(respostas: (RespostaAnthropic | Error)[]) {
  const chamadas: Params[] = [];
  const sinais: (AbortSignal | undefined)[] = [];
  const cliente: ClienteAnthropic = {
    messages: {
      async create(params, opcoes) {
        chamadas.push(structuredClone(params));
        sinais.push(opcoes?.signal);
        const r = respostas.shift();
        if (!r) throw new Error("sem resposta roteirizada");
        if (r instanceof Error) throw r;
        return r;
      },
    },
  };
  return { cliente, chamadas, sinais };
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

describe("adaptador Anthropic (AG-04, AG-11, AG-14, AG-15)", () => {
  it("AG-04: converte tools em input_schema, sistema em system e envia modelo e max_tokens", async () => {
    const { cliente, chamadas } = clienteFalso([{ content: [{ type: "text", text: "ok" }] }]);
    await new AdaptadorAnthropic(cliente, "claude-x").gerar(pedido());
    const [c] = chamadas;
    expect(c?.model).toBe("claude-x");
    expect(c?.max_tokens).toBe(1024);
    expect(c?.system).toBe("SISTEMA");
    expect(c?.tools).toEqual([
      {
        name: "buscar_marca",
        description: "Busca a marca no catálogo.",
        input_schema: expect.objectContaining({
          type: "object",
          properties: { nome: { type: "string" } },
        }),
      },
    ]);
    expect(c?.messages).toEqual([{ role: "user", content: "olá" }]);
  });

  it("AG-15: repassa o signal no 2º argumento do create", async () => {
    const { cliente, sinais } = clienteFalso([{ content: [] }]);
    const controle = new AbortController();
    await new AdaptadorAnthropic(cliente, "m").gerar(pedido({ signal: controle.signal }));
    expect(sinais[0]).toBe(controle.signal);
  });

  it("AG-11: lê texto, tool_use (com o id do modelo) e tokens do usage", async () => {
    const { cliente } = clienteFalso([
      {
        content: [
          { type: "text", text: "vou checar" },
          { type: "tool_use", id: "toolu_1", name: "buscar_marca", input: { nome: "Nubank" } },
        ],
        usage: { input_tokens: 120, output_tokens: 30 },
      },
    ]);
    const r = await new AdaptadorAnthropic(cliente, "m").gerar(pedido());
    expect(r.texto).toBe("vou checar");
    expect(r.chamadas).toEqual([
      { id: "toolu_1", nome: "buscar_marca", argumentos: { nome: "Nubank" } },
    ]);
    expect(r.tokens_entrada).toBe(120);
    expect(r.tokens_saida).toBe(30);
  });

  it("AG-11: sem usage os tokens são 0", async () => {
    const { cliente } = clienteFalso([{ content: [] }]);
    const r = await new AdaptadorAnthropic(cliente, "m").gerar(pedido());
    expect(r).toEqual({ texto: "", chamadas: [], tokens_entrada: 0, tokens_saida: 0 });
  });

  it("AG-01: ida e volta de tool_use/tool_result mantém os ids pareados e agrupa resultados", async () => {
    const { cliente, chamadas } = clienteFalso([
      {
        content: [
          { type: "tool_use", id: "toolu_a", name: "buscar_marca", input: { nome: "A" } },
          { type: "tool_use", id: "toolu_b", name: "buscar_marca", input: { nome: "B" } },
        ],
      },
      { content: [{ type: "text", text: "fim" }] },
    ]);
    const adaptador = new AdaptadorAnthropic(cliente, "m");
    const primeira = await adaptador.gerar(pedido());
    await adaptador.gerar(
      pedido({
        mensagens: [
          { papel: "usuario", conteudo: "olá" },
          { papel: "assistente", conteudo: "", chamadas: primeira.chamadas },
          { papel: "tool", chamadaId: "toolu_a", nome: "buscar_marca", conteudo: "RA" },
          { papel: "tool", chamadaId: "toolu_b", nome: "buscar_marca", conteudo: "RB" },
        ],
      }),
    );
    const mensagens = chamadas[1]?.messages ?? [];
    expect(mensagens).toHaveLength(3);
    expect(mensagens[1]).toEqual({
      role: "assistant",
      content: [
        { type: "tool_use", id: "toolu_a", name: "buscar_marca", input: { nome: "A" } },
        { type: "tool_use", id: "toolu_b", name: "buscar_marca", input: { nome: "B" } },
      ],
    });
    expect(mensagens[2]).toEqual({
      role: "user",
      content: [
        { type: "tool_result", tool_use_id: "toolu_a", content: "RA" },
        { type: "tool_result", tool_use_id: "toolu_b", content: "RB" },
      ],
    });
  });

  it("AG-15: erro do SDK (429/5xx) é lançado, não engolido", async () => {
    for (const status of [429, 503]) {
      const { cliente } = clienteFalso([Object.assign(new Error(`${status} erro`), { status })]);
      await expect(new AdaptadorAnthropic(cliente, "m").gerar(pedido())).rejects.toThrow(
        String(status),
      );
    }
  });
});

describe("escolha do provedor anthropic (AG-12)", () => {
  it("AG-12: LLM_PROVIDER=anthropic com ANTHROPIC_API_KEY devolve o analisador (com ou sem base URL)", () => {
    expect(
      escolherAnalisador({ LLM_PROVIDER: "anthropic", ANTHROPIC_API_KEY: "k" }),
    ).toBeInstanceOf(AnalisadorAgente);
    expect(
      escolherAnalisador({
        LLM_PROVIDER: "anthropic",
        ANTHROPIC_API_KEY: "k",
        ANTHROPIC_BASE_URL: "https://compativel.example",
      }),
    ).toBeInstanceOf(AnalisadorAgente);
  });

  it("AG-12: LLM_PROVIDER=anthropic sem ANTHROPIC_API_KEY falha com mensagem clara", () => {
    expect(() => escolherAnalisador({ LLM_PROVIDER: "anthropic" })).toThrow(/ANTHROPIC_API_KEY/);
  });

  it("AG-12: ANTHROPIC_BASE_URL precisa ser https (http só em localhost)", () => {
    const com = (url: string) => () =>
      escolherAnalisador({
        LLM_PROVIDER: "anthropic",
        ANTHROPIC_API_KEY: "k",
        ANTHROPIC_BASE_URL: url,
      });
    for (const ruim of [
      "http://compativel.example",
      "ftp://compativel.example",
      "compativel.example",
      "http://localhost.evil.example",
    ]) {
      expect(com(ruim), ruim).toThrow(/ANTHROPIC_BASE_URL/);
    }
    for (const boa of [
      "https://compativel.example/v1",
      "http://localhost:8080",
      "http://127.0.0.1:4000/v1",
      "http://[::1]:4000",
    ]) {
      expect(com(boa)(), boa).toBeInstanceOf(AnalisadorAgente);
    }
  });

  it("AG-12: o modelo padrão depende do provedor e LLM_MODEL sempre vence", () => {
    expect(carregarConfig({ LLM_PROVIDER: "anthropic" }).llmModelo).toBe("claude-haiku-5-5");
    expect(carregarConfig({ LLM_PROVIDER: "gemini" }).llmModelo).toBe("gemini-3.8-flash");
    expect(carregarConfig({}).llmModelo).toBe("gemini-3.8-flash");
    expect(carregarConfig({ LLM_PROVIDER: "anthropic", LLM_MODEL: "outro" }).llmModelo).toBe(
      "outro",
    );
  });
});

describe("preço por env (AG-11)", () => {
  const chaves = ["LLM_PRECO_ENTRADA_USD_1M", "LLM_PRECO_SAIDA_USD_1M"] as const;
  function comEnv(valores: Partial<Record<(typeof chaves)[number], string>>, fn: () => void) {
    const antes = chaves.map((k) => process.env[k]);
    try {
      for (const k of chaves) delete process.env[k];
      Object.assign(process.env, valores);
      fn();
    } finally {
      chaves.forEach((k, i) => {
        const v = antes[i];
        if (v === undefined) delete process.env[k];
        else process.env[k] = v;
      });
    }
  }

  it("AG-11: usa os preços do env para qualquer modelo", () => {
    comEnv({ LLM_PRECO_ENTRADA_USD_1M: "1", LLM_PRECO_SAIDA_USD_1M: "5" }, () => {
      expect(custoUsd("claude-haiku-5-5", 1_000_000, 1_000_000)).toBeCloseTo(6, 10);
      expect(custoUsd("gemini-3.8-flash", 1_000_000, 0)).toBeCloseTo(1, 10);
    });
  });

  it("AG-11: sem env e modelo fora da tabela, o custo é 0", () => {
    comEnv({}, () => {
      expect(custoUsd("claude-haiku-5-5", 1000, 1000)).toBe(0);
    });
  });
});

describe("POST /api/analises com cliente anthropic falso (AG-12)", () => {
  let pg: PGlite;
  let app: Awaited<ReturnType<typeof buildApp>>;
  const { cliente, chamadas } = clienteFalso([
    {
      content: [
        {
          type: "tool_use",
          id: "toolu_v",
          name: "registrar_veredito",
          input: {
            classificacao: "dangerous",
            confianca: 0.9,
            marca_imitada: null,
            motivos: ["O endereço tem sinais típicos de golpe."],
            recomendacao: "Não clique no link.",
            sinais_de_manipulacao: false,
          },
        },
      ],
      usage: { input_tokens: 150, output_tokens: 25 },
    },
  ]);

  beforeAll(async () => {
    pg = new PGlite();
    const db = drizzle(pg, { schema });
    await migrate(db, {
      migrationsFolder: fileURLToPath(new URL("../../drizzle", import.meta.url)),
    });
    app = await buildApp({
      config: carregarConfig({}),
      logger: false,
      registrarRotas: (a) =>
        registrarRotasAnalises(a, {
          repo: criarRepositorio(db),
          analisador: new AnalisadorAgente({
            criarLlm: () => new AdaptadorAnthropic(cliente, "claude-haiku-5-5"),
            modelo: "claude-haiku-5-5",
          }),
        }),
    });
  });

  afterAll(async () => {
    await pg.close();
  });

  it("AG-12: passa pelo loop, grava o veredito e os tokens do usage", async () => {
    const id = randomUUID();
    const res = await app.inject({
      method: "POST",
      url: "/api/analises",
      headers: { "x-cliente-id": id },
      payload: { texto: "Seu pix caiu, confirme em https://banco-falso.example/login agora" },
    });
    expect(res.statusCode).toBe(201);
    const criada = res.json();
    expect(criada.veredito.classificacao).toBe("dangerous");
    expect(criada.tokens_entrada).toBe(150);
    expect(criada.tokens_saida).toBe(25);
    expect(chamadas[0]?.model).toBe("claude-haiku-5-5");
    expect(chamadas[0]?.tools.map((t) => t.name)).toContain("registrar_veredito");
  });
});
