import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { PublicarNoMural } from "../src/componentes/PublicarNoMural";
import { TelaAnalise } from "../src/componentes/TelaAnalise";
import {
  ErroApi,
  type AlertaMural,
  type Analise,
  type ApiMural,
  type PropostaMural,
} from "../src/api/tipos";

const INJECAO = "<img src=x onerror=alert(1)>";

function analise(extra: Partial<Analise["veredito"]> = {}): Analise {
  return {
    id: "a1",
    criada_em: "2026-12-14T15:30:00.000Z",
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
      ...extra,
    },
    tokens_entrada: 0,
    tokens_saida: 0,
    custo_usd: 0,
    latencia_ms: 1000,
  };
}

function proposta(
  id = "p1",
  aviso = "Link classificado como perigoso pelo Link Guard.",
): PropostaMural {
  return {
    proposta_id: id,
    expira_em: "2026-12-14T15:45:00.000Z",
    previa: { dominio: "itau-seguro-pix[.]com", marca: "Itaú", aviso },
  };
}

const ALERTA: AlertaMural = { ...proposta().previa, publicada_em: "2026-12-14T15:31:00.000Z" };

type Api = Pick<ApiMural, "criarProposta" | "publicarNoMural">;

function apiFalsa(
  propostas: Array<PropostaMural | ErroApi> = [proposta()],
  publicacoes: Array<AlertaMural | ErroApi> = [ALERTA],
): Api {
  let nP = 0;
  let nPub = 0;
  return {
    criarProposta: vi.fn(async () => {
      const r = propostas[Math.min(nP++, propostas.length - 1)];
      if (r instanceof ErroApi) throw r;
      return r;
    }),
    publicarNoMural: vi.fn(async () => {
      const r = publicacoes[Math.min(nPub++, publicacoes.length - 1)];
      if (r instanceof ErroApi) throw r;
      return r;
    }),
  };
}

const BOTAO_PUBLICAR = { name: "Publicar alerta no mural" };
const BOTAO_CONFIRMAR = { name: "Confirmar publicação" };

async function abrirPrevia(api: Api, a: Analise = analise()) {
  const usuario = userEvent.setup();
  render(<PublicarNoMural api={api} analise={a} />);
  await usuario.click(screen.getByRole("button", BOTAO_PUBLICAR));
  await screen.findByRole("button", BOTAO_CONFIRMAR);
  return usuario;
}

describe("MU-01: oferecer a publicação", () => {
  it('MU-01: oferece "Publicar alerta no mural" para golpe com confiança ≥ 0,8', () => {
    render(<PublicarNoMural api={apiFalsa()} analise={analise()} />);
    expect(screen.getByRole("button", BOTAO_PUBLICAR)).toBeInTheDocument();
  });

  it.each([
    ["suspeito", { classificacao: "suspicious" as const }],
    ["confiança abaixo de 0,8", { confianca: 0.79 }],
    ["sinais de manipulação", { sinais_de_manipulacao: true }],
  ])("MU-01: não oferece quando é %s", (_caso, extra) => {
    render(<PublicarNoMural api={apiFalsa()} analise={analise(extra)} />);
    expect(screen.queryByRole("button", BOTAO_PUBLICAR)).not.toBeInTheDocument();
  });

  it("MU-01: a tela de análise só oferece quando recebe a API do mural", async () => {
    const usuario = userEvent.setup();
    const api = { criarAnalise: vi.fn(async () => analise()) };
    const { unmount } = render(<TelaAnalise api={api} />);
    await usuario.type(screen.getByLabelText("Mensagem recebida"), "https://itau-seguro-pix.com");
    await usuario.click(screen.getByRole("button", { name: "Analisar" }));
    await screen.findByText("Golpe");
    expect(screen.queryByRole("button", BOTAO_PUBLICAR)).not.toBeInTheDocument();
    unmount();

    render(<TelaAnalise api={api} mural={apiFalsa()} />);
    await usuario.type(screen.getByLabelText("Mensagem recebida"), "https://itau-seguro-pix.com");
    await usuario.click(screen.getByRole("button", { name: "Analisar" }));
    expect(await screen.findByRole("button", BOTAO_PUBLICAR)).toBeInTheDocument();
  });
});

describe("MU-02: revisar e confirmar antes de publicar", () => {
  it("MU-02: mostra a prévia sem publicar nada", async () => {
    const api = apiFalsa();
    await abrirPrevia(api);
    expect(api.criarProposta).toHaveBeenCalledWith("a1");
    expect(api.publicarNoMural).not.toHaveBeenCalled();
    expect(screen.getByText("itau-seguro-pix[.]com")).toBeInTheDocument();
    expect(screen.getByText("Itaú")).toBeInTheDocument();
    expect(
      screen.getByText("Link classificado como perigoso pelo Link Guard."),
    ).toBeInTheDocument();
  });

  it('MU-02: "Cancelar" volta sem publicar', async () => {
    const api = apiFalsa();
    const usuario = await abrirPrevia(api);
    await usuario.click(screen.getByRole("button", { name: "Cancelar" }));
    expect(screen.getByRole("button", BOTAO_PUBLICAR)).toBeInTheDocument();
    expect(api.publicarNoMural).not.toHaveBeenCalled();
  });

  it('MU-02: "Confirmar publicação" publica a prévia revisada e mostra o link do mural', async () => {
    const api = apiFalsa();
    const usuario = await abrirPrevia(api);
    await usuario.click(screen.getByRole("button", BOTAO_CONFIRMAR));
    expect(await screen.findByText("Alerta publicado no mural.")).toBeInTheDocument();
    expect(api.publicarNoMural).toHaveBeenCalledWith("p1");
    expect(screen.getByRole("link", { name: "Ver o mural" })).toHaveAttribute("href", "#/mural");
  });

  it("MU-02: prévia inválida (409 PROPOSTA_INVALIDA) oferece gerar outra", async () => {
    const api = apiFalsa(
      [proposta("p1"), proposta("p2")],
      [new ErroApi(409, "PROPOSTA_INVALIDA", "A prévia não vale mais."), ALERTA],
    );
    const usuario = await abrirPrevia(api);
    await usuario.click(screen.getByRole("button", BOTAO_CONFIRMAR));
    expect(await screen.findByRole("alert")).toHaveTextContent("A prévia não vale mais.");

    await usuario.click(screen.getByRole("button", { name: "Gerar nova prévia" }));
    await usuario.click(await screen.findByRole("button", BOTAO_CONFIRMAR));
    expect(await screen.findByText("Alerta publicado no mural.")).toBeInTheDocument();
    expect(api.publicarNoMural).toHaveBeenLastCalledWith("p2");
  });

  it("MU-02: prévia expirada (404) explica e oferece gerar outra", async () => {
    const api = apiFalsa(
      [proposta()],
      [new ErroApi(404, "NAO_ENCONTRADA", "Não encontramos o que você procurou.")],
    );
    const usuario = await abrirPrevia(api);
    await usuario.click(screen.getByRole("button", BOTAO_CONFIRMAR));
    expect(await screen.findByRole("alert")).toHaveTextContent("A prévia expirou");
    expect(screen.getByRole("button", { name: "Gerar nova prévia" })).toBeInTheDocument();
  });

  it('API-08: 503 ao publicar oferece "Tentar de novo" com a mesma prévia', async () => {
    const api = apiFalsa(
      [proposta()],
      [new ErroApi(503, "BANCO_INDISPONIVEL", "O armazenamento está fora do ar agora."), ALERTA],
    );
    const usuario = await abrirPrevia(api);
    await usuario.click(screen.getByRole("button", BOTAO_CONFIRMAR));
    await usuario.click(await screen.findByRole("button", { name: "Tentar de novo" }));
    expect(await screen.findByText("Alerta publicado no mural.")).toBeInTheDocument();
    expect(api.publicarNoMural).toHaveBeenCalledTimes(2);
    expect(api.criarProposta).toHaveBeenCalledTimes(1);
  });

  it("API-08: 422 ANALISE_NAO_ELEGIVEL mostra a mensagem sem nova tentativa", async () => {
    const usuario = userEvent.setup();
    const api = apiFalsa([
      new ErroApi(422, "ANALISE_NAO_ELEGIVEL", "Esta análise não pode ser publicada no mural."),
    ]);
    render(<PublicarNoMural api={api} analise={analise()} />);
    await usuario.click(screen.getByRole("button", BOTAO_PUBLICAR));
    expect(await screen.findByRole("alert")).toHaveTextContent("não pode ser publicada");
    expect(
      screen.queryByRole("button", { name: /Tentar de novo|Gerar nova prévia/ }),
    ).not.toBeInTheDocument();
  });

  it("API-08: 409 JA_PUBLICADA mostra a mensagem e o link do mural", async () => {
    const usuario = userEvent.setup();
    const api = apiFalsa([
      new ErroApi(409, "JA_PUBLICADA", "Esta análise já foi publicada no mural."),
    ]);
    render(<PublicarNoMural api={api} analise={analise()} />);
    await usuario.click(screen.getByRole("button", BOTAO_PUBLICAR));
    expect(await screen.findByRole("alert")).toHaveTextContent("já foi publicada");
    expect(screen.getByRole("link", { name: "Ver o mural" })).toHaveAttribute("href", "#/mural");
  });
});

describe("MU-03: prévia fixa, sem edição", () => {
  it("MU-03: a prévia não tem campo editável", async () => {
    await abrirPrevia(apiFalsa());
    expect(screen.queryByRole("textbox")).not.toBeInTheDocument();
  });

  it("API-09: texto da prévia aparece como texto, nunca como HTML", async () => {
    await abrirPrevia(apiFalsa([proposta("p1", INJECAO)]));
    expect(screen.getByText(INJECAO)).toBeInTheDocument();
    expect(document.querySelector("img")).toBeNull();
  });
});
