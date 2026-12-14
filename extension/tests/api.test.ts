import { describe, it, expect, vi } from "vitest";
import { criarClienteIa, obterClienteId, podeTentarDeNovo, ErroApi } from "../src/api";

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

function armazenamentoEmMemoria(): Storage {
  const dados = new Map<string, string>();
  return {
    get length() {
      return dados.size;
    },
    clear: () => dados.clear(),
    getItem: (k) => dados.get(k) ?? null,
    key: (i) => [...dados.keys()][i] ?? null,
    removeItem: (k) => void dados.delete(k),
    setItem: (k, v) => void dados.set(k, v),
  };
}

describe("X-Cliente-Id da extensão", () => {
  it("HI-05: gera um UUID na primeira vez e reaproveita depois", () => {
    const armazenamento = armazenamentoEmMemoria();
    const primeiro = obterClienteId(armazenamento);
    expect(primeiro).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i);
    expect(obterClienteId(armazenamento)).toBe(primeiro);
  });

  it("HI-05: troca um valor salvo que não é UUID", () => {
    const armazenamento = armazenamentoEmMemoria();
    armazenamento.setItem("link-guard:cliente-id", "nao-e-uuid");
    const id = obterClienteId(armazenamento);
    expect(id).not.toBe("nao-e-uuid");
    expect(armazenamento.getItem("link-guard:cliente-id")).toBe(id);
  });
});
