import { describe, expect, it, vi } from "vitest";
import { muralHabilitado } from "../src/api";
import { criarApiHttp } from "../src/api/cliente";
import { criarApiSimulada } from "../src/api/simulada";
import { ErroApi, podePublicarNoMural, type Analise } from "../src/api/tipos";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const PROPOSTA_ID = "7d1e7c3a-5b2f-4c1d-8e9a-0f1a2b3c4d5e";

const PROPOSTA = {
  proposta_id: PROPOSTA_ID,
  expira_em: "2026-12-14T17:15:00.000Z",
  previa: {
    dominio: "itau-seguro-pix[.]com",
    marca: "Itaú",
    aviso: "Link classificado como perigoso pelo Link Guard.",
  },
};

const ALERTA = {
  dominio: "itau-seguro-pix[.]com",
  marca: "Itaú",
  aviso: "Link classificado como perigoso pelo Link Guard.",
  publicada_em: "2026-12-14T17:01:00.000Z",
};

function resposta(status: number, corpo: unknown) {
  return new Response(JSON.stringify(corpo), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

function veredito(extra: Partial<Analise["veredito"]> = {}): Analise["veredito"] {
  return {
    classificacao: "dangerous",
    confianca: 0.9,
    marca_imitada: "Itaú",
    motivos: ["O domínio imita o Itaú"],
    recomendacao: "Não clique.",
    sinais_de_manipulacao: false,
    ...extra,
  };
}

describe("MU-01: quando oferecer a publicação", () => {
  it("MU-01: oferece para dangerous com confiança ≥ 0,8 e sem sinais de manipulação", () => {
    expect(podePublicarNoMural(veredito())).toBe(true);
    expect(podePublicarNoMural(veredito({ confianca: 0.8 }))).toBe(true);
  });

  it("MU-01: não oferece para outras classificações, confiança baixa ou manipulação", () => {
    expect(podePublicarNoMural(veredito({ classificacao: "suspicious" }))).toBe(false);
    expect(podePublicarNoMural(veredito({ confianca: 0.79 }))).toBe(false);
    expect(podePublicarNoMural(veredito({ sinais_de_manipulacao: true }))).toBe(false);
  });
});

describe("mural desligado por padrão", () => {
  it("MU-04: só habilita com VITE_MURAL_HABILITADO=1", () => {
    const base = { BASE_URL: "/", MODE: "test", DEV: false, PROD: false, SSR: false };
    expect(muralHabilitado({ ...base })).toBe(false);
    expect(muralHabilitado({ ...base, VITE_MURAL_HABILITADO: "true" })).toBe(false);
    expect(muralHabilitado({ ...base, VITE_MURAL_HABILITADO: "1" })).toBe(true);
  });
});

describe("cliente HTTP do mural", () => {
  it("MU-01: cria a proposta com o X-Cliente-Id e devolve a prévia", async () => {
    const fetchFn = vi.fn(async () => resposta(201, PROPOSTA));
    const api = criarApiHttp("http://api.teste/", fetchFn);

    expect(await api.criarProposta("a1")).toEqual(PROPOSTA);
    const [url, init] = fetchFn.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("http://api.teste/api/mural/propostas");
    expect(init.method).toBe("POST");
    expect(JSON.parse(String(init.body))).toEqual({ analise_id: "a1" });
    expect((init.headers as Record<string, string>)["X-Cliente-Id"]).toMatch(UUID);
  });

  it("MU-02: publica enviando só a proposta e confirmado: true", async () => {
    const fetchFn = vi.fn(async () => resposta(201, ALERTA));
    const api = criarApiHttp("http://api.teste", fetchFn);

    expect(await api.publicarNoMural(PROPOSTA_ID)).toEqual(ALERTA);
    const [url, init] = fetchFn.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("http://api.teste/api/mural/publicacoes");
    expect(JSON.parse(String(init.body))).toEqual({ proposta_id: PROPOSTA_ID, confirmado: true });
  });

  it("MU-04: lista o mural sem enviar o X-Cliente-Id (rota pública)", async () => {
    const fetchFn = vi.fn(async () => resposta(200, { itens: [ALERTA] }));
    const api = criarApiHttp("http://api.teste", fetchFn);

    expect(await api.listarMural()).toEqual([ALERTA]);
    const [url, init] = fetchFn.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("http://api.teste/api/mural");
    expect(init.method).toBe("GET");
    expect(init.headers as Record<string, string>).not.toHaveProperty("X-Cliente-Id");
  });

  it("MU-03: corpo fora do formato vira ERRO_INTERNO, sem quebrar a tela", async () => {
    const api = criarApiHttp(
      "http://api.teste",
      vi.fn(async () => resposta(200, { itens: [{ dominio: 1 }] })),
    );
    await expect(api.listarMural()).rejects.toMatchObject({ codigo: "ERRO_INTERNO" });
  });

  it("API-02: traduz 409 PROPOSTA_INVALIDA em ErroApi com a mensagem da API", async () => {
    const api = criarApiHttp(
      "http://api.teste",
      vi.fn(async () =>
        resposta(409, { erro: { codigo: "PROPOSTA_INVALIDA", mensagem: "Gere uma nova prévia." } }),
      ),
    );
    const erro = await api.publicarNoMural(PROPOSTA_ID).catch((e: unknown) => e);
    expect(erro).toBeInstanceOf(ErroApi);
    expect(erro).toMatchObject({ status: 409, codigo: "PROPOSTA_INVALIDA" });
  });
});

describe("API simulada do mural", () => {
  async function analiseDeGolpe(api: ReturnType<typeof criarApiSimulada>) {
    return api.criarAnalise("Seu Pix foi bloqueado: https://itau-seguro-pix.com/cpf");
  }

  it("MU-01/MU-02: gera prévia de análise elegível e publica só depois de confirmar", async () => {
    const api = criarApiSimulada({ atrasoMs: 0, cenario: "vazio" });
    const analise = await analiseDeGolpe(api);

    const proposta = await api.criarProposta(analise.id);
    expect(proposta.previa.dominio).toBe("itau-seguro-pix[.]com");
    expect(await api.listarMural()).toEqual([]);

    const alerta = await api.publicarNoMural(proposta.proposta_id);
    expect(alerta.dominio).toBe("itau-seguro-pix[.]com");
    expect(await api.listarMural()).toEqual([alerta]);
  });

  it("MU-01: análise não elegível recebe 422 ANALISE_NAO_ELEGIVEL", async () => {
    const api = criarApiSimulada({ atrasoMs: 0, cenario: "vazio" });
    const analise = await api.criarAnalise("Reunião: https://www.google.com/calendar");
    await expect(api.criarProposta(analise.id)).rejects.toMatchObject({
      status: 422,
      codigo: "ANALISE_NAO_ELEGIVEL",
    });
  });

  it("HI-06: apagar a análise invalida a prévia pendente, mas não o alerta já publicado", async () => {
    const api = criarApiSimulada({ atrasoMs: 0, cenario: "vazio" });
    const pendente = await analiseDeGolpe(api);
    const previa = await api.criarProposta(pendente.id);
    await api.apagarAnalise(pendente.id);
    await expect(api.publicarNoMural(previa.proposta_id)).rejects.toMatchObject({ status: 404 });
    expect(await api.listarMural()).toEqual([]);

    const publicada = await analiseDeGolpe(api);
    await api.publicarNoMural((await api.criarProposta(publicada.id)).proposta_id);
    await api.apagarAnalise(publicada.id);
    expect(await api.listarMural()).toHaveLength(1);
  });

  it("MU-02: a proposta é de uso único e domínio repetido recebe 409 JA_PUBLICADA", async () => {
    const api = criarApiSimulada({ atrasoMs: 0, cenario: "vazio" });
    const analise = await analiseDeGolpe(api);
    const proposta = await api.criarProposta(analise.id);
    await api.publicarNoMural(proposta.proposta_id);

    await expect(api.publicarNoMural(proposta.proposta_id)).rejects.toMatchObject({
      codigo: "NAO_ENCONTRADA",
    });
    await expect(api.criarProposta(analise.id)).rejects.toMatchObject({
      status: 409,
      codigo: "JA_PUBLICADA",
    });
  });
});
