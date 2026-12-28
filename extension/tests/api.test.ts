import { describe, it, expect, vi } from "vitest";
import {
  criarClienteIa,
  criarObtentorDeClienteId,
  obterClienteId,
  podeTentarDeNovo,
  ErroApi,
  type ArmazenamentoChaves,
} from "../src/api";

const ID = "6f1c2a4e-8b3d-4c5e-9f7a-1b2c3d4e5f60";

const analise = {
  id: "a1",
  criada_em: "2026-12-14T12:00:00.000Z",
  texto: "https://banco-falso.xyz/login",
  url_analisada: "https://banco-falso.xyz/login",
  outras_urls: 0,
  veredito: {
    classificacao: "dangerous",
    confianca: 0.9,
    marca_imitada: "Banco do Brasil",
    motivos: ["Domínio imita um banco"],
    recomendacao: "Não clique.",
    sinais_de_manipulacao: false,
  },
  tokens_entrada: 10,
  tokens_saida: 5,
  custo_usd: 0,
  latencia_ms: 100,
};

function resposta(status: number, corpo: unknown, headers: Record<string, string> = {}) {
  return new Response(JSON.stringify(corpo), {
    status,
    headers: { "Content-Type": "application/json", ...headers },
  });
}

describe("HI-05: primeiros pedidos simultâneos", () => {
  function armazenamentoVazio() {
    const itens = new Map<string, string>();
    return {
      get: vi.fn(async (chave: string) => itens.get(chave)),
      set: vi.fn(async (chave: string, valor: string) => void itens.set(chave, valor)),
    };
  }

  it("HI-05: dois pedidos ao mesmo tempo usam o mesmo id, gravado uma vez", async () => {
    const armazenamento = armazenamentoVazio();
    const obter = criarObtentorDeClienteId(armazenamento);
    const [a, b] = await Promise.all([obter(), obter()]);
    expect(a).toBe(b);
    expect(armazenamento.set).toHaveBeenCalledTimes(1);
    expect(await obter()).toBe(a);
  });

  it("HI-05: falha do armazenamento não fica presa para o pedido seguinte", async () => {
    const armazenamento = armazenamentoVazio();
    armazenamento.get.mockRejectedValueOnce(new Error("indisponível"));
    const obter = criarObtentorDeClienteId(armazenamento);
    await expect(obter()).rejects.toThrow("indisponível");
    await expect(obter()).resolves.toMatch(/^[0-9a-f-]{36}$/);
  });
});

describe("cliente da IA na extensão", () => {
  it("API-05: envia o link como `texto` no POST /api/analises com o X-Cliente-Id", async () => {
    const fetchFn = vi.fn(async () => resposta(201, analise));
    const cliente = criarClienteIa("https://api.exemplo.com/", {
      fetchFn,
      obterClienteId: () => ID,
    });

    const resultado = await cliente.analisarLink("https://banco-falso.xyz/login");

    expect(fetchFn).toHaveBeenCalledTimes(1);
    const [url, init] = fetchFn.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://api.exemplo.com/api/analises");
    expect(init.method).toBe("POST");
    expect(JSON.parse(init.body as string)).toEqual({ texto: "https://banco-falso.xyz/login" });
    expect(init.headers).toMatchObject({
      "Content-Type": "application/json",
      "X-Cliente-Id": ID,
    });
    expect(resultado.veredito.classificacao).toBe("dangerous");
  });

  it("API-08: erro da API vira ErroApi com a mensagem do backend e o Retry-After", async () => {
    const fetchFn = vi.fn(async () =>
      resposta(
        429,
        { erro: { codigo: "LIMITE_EXCEDIDO", mensagem: "Muitas análises. Espere um pouco." } },
        { "Retry-After": "30" },
      ),
    );
    const cliente = criarClienteIa("https://api.exemplo.com", {
      fetchFn,
      obterClienteId: () => ID,
    });

    const erro = await cliente.analisarLink("https://x.com").catch((e: unknown) => e);

    expect(erro).toBeInstanceOf(ErroApi);
    expect(erro).toMatchObject({
      status: 429,
      codigo: "LIMITE_EXCEDIDO",
      mensagem: "Muitas análises. Espere um pouco.",
      retryAfterSegundos: 30,
    });
  });

  it("API-08: falha de rede vira SEM_CONEXAO", async () => {
    const fetchFn = vi.fn(async () => {
      throw new TypeError("Failed to fetch");
    });
    const cliente = criarClienteIa("https://api.exemplo.com", {
      fetchFn,
      obterClienteId: () => ID,
    });

    await expect(cliente.analisarLink("https://x.com")).rejects.toMatchObject({
      status: 0,
      codigo: "SEM_CONEXAO",
    });
  });

  it("API-08: se a API não responde em 25 s, desiste e oferece nova tentativa (SEM_CONEXAO)", async () => {
    vi.useFakeTimers();
    try {
      const fetchFn = vi.fn(
        (_url: string, init?: RequestInit) =>
          new Promise<Response>((_resolve, reject) => {
            init?.signal?.addEventListener("abort", () =>
              reject(new DOMException("aborted", "AbortError")),
            );
          }),
      );
      const cliente = criarClienteIa("https://api.exemplo.com", {
        fetchFn: fetchFn as unknown as typeof fetch,
        obterClienteId: () => ID,
      });

      const resultado = cliente.analisarLink("https://x.com").catch((e: unknown) => e);
      await vi.advanceTimersByTimeAsync(24_999);
      expect(fetchFn.mock.calls[0]?.[1]?.signal?.aborted).toBe(false);
      await vi.advanceTimersByTimeAsync(1);

      expect(await resultado).toMatchObject({ status: 0, codigo: "SEM_CONEXAO" });
    } finally {
      vi.useRealTimers();
    }
  });

  it("resposta 201 fora do formato vira ERRO_INTERNO, sem derrubar o popup", async () => {
    const fetchFn = vi.fn(async () =>
      resposta(201, { id: "a1", veredito: { classificacao: "x" } }),
    );
    const cliente = criarClienteIa("https://api.exemplo.com", {
      fetchFn,
      obterClienteId: () => ID,
    });

    await expect(cliente.analisarLink("https://x.com")).rejects.toMatchObject({
      codigo: "ERRO_INTERNO",
    });
  });

  it("API-08: só 503, 429 e SEM_CONEXAO oferecem nova tentativa", () => {
    for (const codigo of [
      "BANCO_INDISPONIVEL",
      "LLM_INDISPONIVEL",
      "LIMITE_EXCEDIDO",
      "SEM_CONEXAO",
    ]) {
      expect(podeTentarDeNovo(codigo), codigo).toBe(true);
    }
    for (const codigo of ["CORPO_INVALIDO", "SEM_LINK", "TEXTO_LONGO", "ERRO_INTERNO"]) {
      expect(podeTentarDeNovo(codigo), codigo).toBe(false);
    }
  });
});

function armazenamentoEmMemoria(): ArmazenamentoChaves & { dados: Map<string, string> } {
  const dados = new Map<string, string>();
  return {
    dados,
    get: async (chave) => dados.get(chave),
    set: async (chave, valor) => void dados.set(chave, valor),
  };
}

describe("X-Cliente-Id da extensão (chrome.storage.local, ADR-0003)", () => {
  it("HI-05: gera um UUID na primeira vez e reaproveita depois", async () => {
    const armazenamento = armazenamentoEmMemoria();
    const primeiro = await obterClienteId(armazenamento);
    expect(primeiro).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i);
    expect(await obterClienteId(armazenamento)).toBe(primeiro);
  });

  it("HI-05: troca um valor salvo que não é UUID", async () => {
    const armazenamento = armazenamentoEmMemoria();
    armazenamento.dados.set("link-guard:cliente-id", "nao-e-uuid");
    const id = await obterClienteId(armazenamento);
    expect(id).not.toBe("nao-e-uuid");
    expect(armazenamento.dados.get("link-guard:cliente-id")).toBe(id);
  });
});
