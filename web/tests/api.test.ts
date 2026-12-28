import { describe, expect, it, vi } from "vitest";
import { criarApiHttp, obterClienteId, TEMPO_LIMITE_ANALISE_MS } from "../src/api/cliente";
import { escolherApi } from "../src/api";
import { criarApiSimulada } from "../src/api/simulada";
import { ErroApi, podeTentarDeNovo, type Analise } from "../src/api/tipos";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const ANALISE: Analise = {
  id: "0b6f6a4e-2a1c-4d8e-9a43-3c1f0d5e7a10",
  criada_em: "2026-12-12T12:00:00.000Z",
  texto: "Seu Pix foi bloqueado: https://itau-seguro-pix.com",
  url_analisada: "https://itau-seguro-pix.com",
  outras_urls: 0,
  veredito: {
    classificacao: "dangerous",
    confianca: 0.92,
    marca_imitada: "Itaú",
    motivos: ["O domínio imita o Itaú"],
    recomendacao: "Não clique.",
    sinais_de_manipulacao: false,
  },
  tokens_entrada: 100,
  tokens_saida: 50,
  custo_usd: 0.0001,
  latencia_ms: 1200,
};

function resposta(status: number, corpo: unknown, cabecalhos: Record<string, string> = {}) {
  return new Response(JSON.stringify(corpo), {
    status,
    headers: { "Content-Type": "application/json", ...cabecalhos },
  });
}

describe("X-Cliente-Id", () => {
  it("gera um UUID na primeira vez e reaproveita depois (HI-05)", () => {
    const primeiro = obterClienteId();
    expect(primeiro).toMatch(UUID);
    expect(obterClienteId()).toBe(primeiro);
  });
});

describe("cliente HTTP da API", () => {
  it("envia POST /api/analises com o texto em JSON e o X-Cliente-Id", async () => {
    const fetchFalso = vi.fn<typeof fetch>().mockResolvedValue(resposta(201, ANALISE));
    const api = criarApiHttp("http://api.teste", fetchFalso);

    const analise = await api.criarAnalise("olha isso https://x.com");

    expect(analise).toEqual(ANALISE);
    const [url, init] = fetchFalso.mock.calls[0];
    expect(url).toBe("http://api.teste/api/analises");
    expect(init?.method).toBe("POST");
    expect(JSON.parse(String(init?.body))).toEqual({ texto: "olha isso https://x.com" });
    const cabecalhos = new Headers(init?.headers);
    expect(cabecalhos.get("Content-Type")).toBe("application/json");
    expect(cabecalhos.get("X-Cliente-Id")).toBe(obterClienteId());
  });

  it("API-08: 429 vira ErroApi com a mensagem da API e o Retry-After em segundos", async () => {
    const fetchFalso = vi
      .fn<typeof fetch>()
      .mockResolvedValue(
        resposta(
          429,
          { erro: { codigo: "LIMITE_EXCEDIDO", mensagem: "Muitas análises seguidas." } },
          { "Retry-After": "42" },
        ),
      );
    const erro = await criarApiHttp("http://api.teste", fetchFalso)
      .criarAnalise("https://x.com")
      .catch((e: unknown) => e);

    expect(erro).toBeInstanceOf(ErroApi);
    expect(erro).toMatchObject({
      status: 429,
      codigo: "LIMITE_EXCEDIDO",
      mensagem: "Muitas análises seguidas.",
      retryAfterSegundos: 42,
    });
  });

  it("resposta de erro fora do formato Erro vira ERRO_INTERNO com mensagem genérica", async () => {
    const fetchFalso = vi
      .fn<typeof fetch>()
      .mockResolvedValue(new Response("<html>502</html>", { status: 502 }));
    const erro = await criarApiHttp("http://api.teste", fetchFalso)
      .criarAnalise("https://x.com")
      .catch((e: unknown) => e);

    expect(erro).toMatchObject({ status: 502, codigo: "ERRO_INTERNO" });
    expect((erro as ErroApi).mensagem).toMatch(/algo deu errado/i);
  });

  it.each([
    ["sem veredito", { ...ANALISE, veredito: undefined }],
    ["motivos que não são lista", { ...ANALISE, veredito: { ...ANALISE.veredito, motivos: "x" } }],
    [
      "classificação desconhecida",
      { ...ANALISE, veredito: { ...ANALISE.veredito, classificacao: "talvez" } },
    ],
    ["corpo que não é objeto", "ok"],
    ["url_analisada que não é texto", { ...ANALISE, url_analisada: {} }],
    ["texto que não é texto nem null", { ...ANALISE, texto: [] }],
    ["criada_em ausente", { ...ANALISE, criada_em: undefined }],
    ["outras_urls negativo", { ...ANALISE, outras_urls: -1 }],
    ["custo que não é número", { ...ANALISE, custo_usd: "0" }],
  ])(
    "sucesso fora do formato Analise (%s) vira ERRO_INTERNO, sem quebrar a tela",
    async (_, corpo) => {
      const fetchFalso = vi.fn<typeof fetch>().mockResolvedValue(resposta(201, corpo));
      const erro = await criarApiHttp("http://api.teste", fetchFalso)
        .criarAnalise("https://x.com")
        .catch((e: unknown) => e);

      expect(erro).toBeInstanceOf(ErroApi);
      expect(erro).toMatchObject({ codigo: "ERRO_INTERNO" });
      expect((erro as ErroApi).mensagem).toMatch(/algo deu errado/i);
    },
  );

  /** fetch que nunca responde e só termina quando o sinal aborta. */
  function fetchPendente() {
    return vi.fn<typeof fetch>(
      (_url, init) =>
        new Promise((_resolve, reject) => {
          init?.signal?.addEventListener("abort", () =>
            reject(new DOMException("aborted", "AbortError")),
          );
        }),
    );
  }

  it("API-13: servidor que não responde: desiste no prazo, sem reenviar, e aponta o histórico", async () => {
    vi.useFakeTimers();
    try {
      const fetchFalso = fetchPendente();
      const pedido = criarApiHttp("http://api.teste", fetchFalso)
        .criarAnalise("https://x.com")
        .catch((e: unknown) => e);
      await vi.advanceTimersByTimeAsync(TEMPO_LIMITE_ANALISE_MS);
      const erro = await pedido;
      expect(erro).toMatchObject({ status: 0, codigo: "DEMOROU" });
      expect((erro as ErroApi).mensagem).toMatch(/histórico/);
      expect(podeTentarDeNovo("DEMOROU")).toBe(false);
      expect(fetchFalso).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it("API-13: cancelamento de quem chamou não vira erro de conexão", async () => {
    const controle = new AbortController();
    const pedido = criarApiHttp("http://api.teste", fetchPendente())
      .criarAnalise("https://x.com", controle.signal)
      .catch((e: unknown) => e);
    controle.abort();
    expect(await pedido).not.toBeInstanceOf(ErroApi);
  });

  it("falha de rede vira SEM_CONEXAO, que permite tentar de novo", async () => {
    const fetchFalso = vi.fn<typeof fetch>().mockRejectedValue(new TypeError("Failed to fetch"));
    const erro = await criarApiHttp("http://api.teste", fetchFalso)
      .criarAnalise("https://x.com")
      .catch((e: unknown) => e);

    expect(erro).toMatchObject({ status: 0, codigo: "SEM_CONEXAO" });
    expect(podeTentarDeNovo((erro as ErroApi).codigo)).toBe(true);
  });
});

describe("API-08: quando oferecer nova tentativa", () => {
  it.each(["BANCO_INDISPONIVEL", "LLM_INDISPONIVEL", "LIMITE_EXCEDIDO", "SEM_CONEXAO"])(
    "API-08: %s permite tentar de novo",
    (codigo) => expect(podeTentarDeNovo(codigo)).toBe(true),
  );

  it.each([
    "CLIENTE_ID_INVALIDO",
    "CORPO_INVALIDO",
    "SEM_LINK",
    "TEXTO_LONGO",
    "NAO_ENCONTRADA",
    "ERRO_INTERNO",
  ])("API-08: %s não permite tentar de novo", (codigo) =>
    expect(podeTentarDeNovo(codigo)).toBe(false),
  );
});

describe("API simulada (VITE_API_SIMULADA=1)", () => {
  const api = criarApiSimulada({ atrasoMs: 0 });

  it("responde uma Analise usando as regras do analyzer", async () => {
    const analise = await api.criarAnalise(
      "Seu Pix foi bloqueado, regularize: https://itau-seguro-pix.com/x e https://b.com",
    );
    expect(analise.url_analisada).toBe("https://itau-seguro-pix.com/x");
    expect(analise.outras_urls).toBe(1);
    expect(analise.veredito.classificacao).toBe("dangerous");
    expect(analise.veredito.marca_imitada).toBe("Itaú");
    expect(analise.veredito.motivos.length).toBeGreaterThanOrEqual(1);
    expect(analise.veredito.motivos.length).toBeLessThanOrEqual(5);
    expect(analise.id).toMatch(UUID);
  });

  it("AL-07: texto sem link responde 400 SEM_LINK com a mensagem da spec", async () => {
    await expect(api.criarAnalise("oi, tudo bem?")).rejects.toMatchObject({
      status: 400,
      codigo: "SEM_LINK",
      mensagem: "Não encontrei nenhum link para analisar.",
    });
  });

  it("AL-08: texto acima de 5.000 caracteres responde 400 TEXTO_LONGO", async () => {
    await expect(api.criarAnalise(`https://x.com ${"a".repeat(5000)}`)).rejects.toMatchObject({
      status: 400,
      codigo: "TEXTO_LONGO",
    });
  });

  it.each([
    ["simular:429", 429, "LIMITE_EXCEDIDO"],
    ["simular:503-llm", 503, "LLM_INDISPONIVEL"],
    ["simular:503-banco", 503, "BANCO_INDISPONIVEL"],
    ["simular:404", 404, "NAO_ENCONTRADA"],
  ])("reproduz o erro %s", async (gatilho, status, codigo) => {
    await expect(api.criarAnalise(`${gatilho} https://x.com`)).rejects.toMatchObject({
      status,
      codigo,
    });
  });

  it("o 429 simulado vem com Retry-After", async () => {
    const erro = await api.criarAnalise("simular:429 https://x.com").catch((e: unknown) => e);
    expect((erro as ErroApi).retryAfterSegundos).toBeGreaterThan(0);
  });
});

describe("escolherApi", () => {
  it("VITE_API_SIMULADA=1 usa a simulada, que não faz requisição", async () => {
    const fetchEspiao = vi.spyOn(globalThis, "fetch");
    const api = escolherApi({ VITE_API_SIMULADA: "1" } as ImportMetaEnv);
    await expect(api.criarAnalise("oi")).rejects.toMatchObject({ codigo: "SEM_LINK" });
    expect(fetchEspiao).not.toHaveBeenCalled();
    fetchEspiao.mockRestore();
  }, 5000);

  it("sem a simulação, chama o backend em VITE_API_URL", async () => {
    const fetchEspiao = vi.spyOn(globalThis, "fetch").mockResolvedValue(resposta(201, ANALISE));
    await escolherApi({ VITE_API_URL: "https://api.exemplo" } as ImportMetaEnv).criarAnalise(
      "https://x.com",
    );
    expect(fetchEspiao.mock.calls[0][0]).toBe("https://api.exemplo/api/analises");
    fetchEspiao.mockRestore();
  });
});

describe("AL-08: limite em pontos de código, como na API", () => {
  it("AL-08: 5.000 caracteres com emoji passam; um a mais é recusado", async () => {
    const api = criarApiSimulada({ atrasoMs: 0, cenario: "vazio" });
    const url = "https://example.org/ ";
    const noLimite = url + "\u{1F680}".repeat(5000 - url.length);
    await expect(api.criarAnalise(noLimite)).resolves.toBeDefined();
    await expect(api.criarAnalise(noLimite + "a")).rejects.toMatchObject({
      codigo: "TEXTO_LONGO",
    });
  });
});
