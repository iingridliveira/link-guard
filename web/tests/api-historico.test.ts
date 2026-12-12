import { afterEach, describe, expect, it, vi } from "vitest";
import { criarApiHttp, obterClienteId } from "../src/api/cliente";
import { criarApiSimulada } from "../src/api/simulada";
import { ErroApi, podeTentarDeNovo, type Analise, type AnaliseDetalhe } from "../src/api/tipos";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function analise(id: string, criada_em = "2026-12-12T12:00:00.000Z"): Analise {
  return {
    id,
    criada_em,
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
}

const DETALHE: AnaliseDetalhe = {
  ...analise("a1"),
  tool_calls: [
    {
      ordem: 1,
      tool: "analisar_url",
      argumentos: { url: "https://itau-seguro-pix.com" },
      resultado_resumo: "classificação local: dangerous",
      ok: true,
      latencia_ms: 3,
    },
    {
      ordem: 2,
      tool: "consultar_registro",
      argumentos: { dominio: "itau-seguro-pix.com" },
      resultado_resumo: "RDAP indisponível",
      ok: false,
      latencia_ms: 5000,
    },
  ],
};

function resposta(status: number, corpo?: unknown) {
  return new Response(corpo === undefined ? null : JSON.stringify(corpo), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

function apiCom(r: Response) {
  const fetchFalso = vi.fn<typeof fetch>().mockResolvedValue(r);
  return { api: criarApiHttp("http://api.teste", fetchFalso), fetchFalso };
}

afterEach(() => {
  localStorage.clear();
  vi.restoreAllMocks();
});

describe("HI-02: listar o histórico", () => {
  it("HI-02: GET /api/analises com o X-Cliente-Id devolve os itens na ordem da API", async () => {
    const itens = [analise("b2", "2026-12-12T13:00:00.000Z"), analise("a1")];
    const { api, fetchFalso } = apiCom(resposta(200, { itens }));

    expect(await api.listarAnalises()).toEqual(itens);

    const [url, init] = fetchFalso.mock.calls[0];
    expect(url).toBe("http://api.teste/api/analises");
    expect(init?.method ?? "GET").toBe("GET");
    expect(new Headers(init?.headers).get("X-Cliente-Id")).toBe(obterClienteId());
  });

  it("HI-02: lista fora do formato vira ERRO_INTERNO, sem quebrar a tela", async () => {
    const { api } = apiCom(resposta(200, { itens: [{ id: "x" }] }));
    await expect(api.listarAnalises()).rejects.toMatchObject({ codigo: "ERRO_INTERNO" });
  });

  it("HI-04: 503 BANCO_INDISPONIVEL vira ErroApi com a mensagem da API e permite tentar de novo", async () => {
    const { api } = apiCom(
      resposta(503, {
        erro: { codigo: "BANCO_INDISPONIVEL", mensagem: "Armazenamento fora do ar." },
      }),
    );
    const erro = await api.listarAnalises().catch((e: unknown) => e);
    expect(erro).toBeInstanceOf(ErroApi);
    expect(erro).toMatchObject({ status: 503, codigo: "BANCO_INDISPONIVEL" });
    expect(podeTentarDeNovo((erro as ErroApi).codigo)).toBe(true);
  });
});

describe("HI-03: abrir uma análise", () => {
  it("HI-03: GET /api/analises/:id devolve a análise com as tool calls", async () => {
    const { api, fetchFalso } = apiCom(resposta(200, DETALHE));
    expect(await api.obterAnalise("a1")).toEqual(DETALHE);
    expect(fetchFalso.mock.calls[0][0]).toBe("http://api.teste/api/analises/a1");
  });

  it("HI-03: o id entra codificado no caminho", async () => {
    const { api, fetchFalso } = apiCom(resposta(200, DETALHE));
    await api.obterAnalise("../saude?x=1");
    expect(fetchFalso.mock.calls[0][0]).toBe("http://api.teste/api/analises/..%2Fsaude%3Fx%3D1");
  });

  it("HI-03: tool_calls fora do formato vira ERRO_INTERNO", async () => {
    const { api } = apiCom(resposta(200, { ...DETALHE, tool_calls: [{ ordem: 1 }] }));
    await expect(api.obterAnalise("a1")).rejects.toMatchObject({ codigo: "ERRO_INTERNO" });
  });

  it("API-03: 404 vira NAO_ENCONTRADA", async () => {
    const { api } = apiCom(
      resposta(404, { erro: { codigo: "NAO_ENCONTRADA", mensagem: "Não encontramos." } }),
    );
    await expect(api.obterAnalise("a1")).rejects.toMatchObject({
      status: 404,
      codigo: "NAO_ENCONTRADA",
    });
  });
});

describe("HI-06: apagar uma análise", () => {
  it("HI-06: DELETE /api/analises/:id com 204 resolve sem corpo", async () => {
    const { api, fetchFalso } = apiCom(resposta(204));
    await expect(api.apagarAnalise("a1")).resolves.toBeUndefined();
    const [url, init] = fetchFalso.mock.calls[0];
    expect(url).toBe("http://api.teste/api/analises/a1");
    expect(init?.method).toBe("DELETE");
    expect(new Headers(init?.headers).get("X-Cliente-Id")).toBe(obterClienteId());
  });

  it("HI-06: 404 ao apagar vira NAO_ENCONTRADA", async () => {
    const { api } = apiCom(
      resposta(404, { erro: { codigo: "NAO_ENCONTRADA", mensagem: "Não encontramos." } }),
    );
    await expect(api.apagarAnalise("a1")).rejects.toMatchObject({ codigo: "NAO_ENCONTRADA" });
  });
});

describe("HI-05: identificador anônimo do navegador", () => {
  it("HI-05: valor salvo que não é UUID é trocado por um novo", () => {
    localStorage.setItem("link-guard:cliente-id", "não-é-uuid");
    const id = obterClienteId();
    expect(id).toMatch(UUID);
    expect(localStorage.getItem("link-guard:cliente-id")).toBe(id);
  });

  it("HI-05: com o localStorage bloqueado, ainda gera um UUID e a requisição sai", async () => {
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new DOMException("bloqueado", "SecurityError");
    });
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new DOMException("bloqueado", "SecurityError");
    });
    expect(obterClienteId()).toMatch(UUID);

    const { api, fetchFalso } = apiCom(resposta(200, { itens: [] }));
    await expect(api.listarAnalises()).resolves.toEqual([]);
    expect(new Headers(fetchFalso.mock.calls[0][1]?.headers).get("X-Cliente-Id")).toMatch(UUID);
  });
});

describe("API simulada: histórico", () => {
  it("HI-02: a análise criada aparece primeiro na lista", async () => {
    const api = criarApiSimulada({ atrasoMs: 0 });
    const antes = await api.listarAnalises();
    const nova = await api.criarAnalise("olha https://itau-seguro-pix.com/x");
    const depois = await api.listarAnalises();
    expect(depois).toHaveLength(antes.length + 1);
    expect(depois[0].id).toBe(nova.id);
  });

  it("HI-03: o detalhe traz tool calls", async () => {
    const api = criarApiSimulada({ atrasoMs: 0 });
    const nova = await api.criarAnalise("olha https://itau-seguro-pix.com/x");
    const detalhe = await api.obterAnalise(nova.id);
    expect(detalhe.id).toBe(nova.id);
    expect(detalhe.tool_calls.length).toBeGreaterThan(0);
  });

  it("HI-06: apagar tira da lista, e abrir de novo dá 404", async () => {
    const api = criarApiSimulada({ atrasoMs: 0 });
    const nova = await api.criarAnalise("olha https://itau-seguro-pix.com/x");
    await api.apagarAnalise(nova.id);
    expect((await api.listarAnalises()).map((a) => a.id)).not.toContain(nova.id);
    await expect(api.obterAnalise(nova.id)).rejects.toMatchObject({ codigo: "NAO_ENCONTRADA" });
    await expect(api.apagarAnalise(nova.id)).rejects.toMatchObject({ codigo: "NAO_ENCONTRADA" });
  });

  it("HI-04: o cenário banco-fora reproduz 503 BANCO_INDISPONIVEL no histórico", async () => {
    const api = criarApiSimulada({ atrasoMs: 0, cenario: "banco-fora" });
    await expect(api.listarAnalises()).rejects.toMatchObject({
      status: 503,
      codigo: "BANCO_INDISPONIVEL",
    });
  });

  it("o cenário vazio começa sem análises", async () => {
    const api = criarApiSimulada({ atrasoMs: 0, cenario: "vazio" });
    expect(await api.listarAnalises()).toEqual([]);
  });
});
