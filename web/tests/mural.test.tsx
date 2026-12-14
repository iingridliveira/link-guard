import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { App } from "../src/App";
import { TelaMural } from "../src/componentes/TelaMural";
import { lerRota } from "../src/rota";
import {
  ErroApi,
  type AlertaMural,
  type AnaliseDetalhe,
  type ApiAnalises,
  type ApiMural,
} from "../src/api/tipos";

const INJECAO = "<img src=x onerror=alert(1)>";

const ALERTAS: AlertaMural[] = [
  {
    dominio: "itau-seguro-pix[.]com",
    marca: "Itaú",
    aviso: "Link classificado como perigoso pelo Link Guard.",
    publicada_em: "2026-12-14T15:31:00.000Z",
  },
  {
    dominio: "entrega-correios[.]top",
    marca: null,
    aviso: "Link classificado como perigoso pelo Link Guard.",
    publicada_em: "2026-12-13T10:00:00.000Z",
  },
];

function apiMural(respostas: Array<AlertaMural[] | ErroApi>): Pick<ApiMural, "listarMural"> {
  let n = 0;
  return {
    listarMural: vi.fn(async () => {
      const r = respostas[Math.min(n++, respostas.length - 1)];
      if (r instanceof ErroApi) throw r;
      return r;
    }),
  };
}

describe("MU-04: tela do mural", () => {
  it("MU-04: lista domínio desarmado, marca imitada e data, na ordem da API", async () => {
    render(<TelaMural api={apiMural([ALERTAS])} />);
    const itens = await screen.findAllByRole("listitem");
    expect(itens).toHaveLength(2);
    expect(within(itens[0]).getByText("itau-seguro-pix[.]com")).toBeInTheDocument();
    expect(within(itens[0]).getByText(/Itaú/)).toBeInTheDocument();
    expect(within(itens[0]).getByText("14/12/2026", { exact: false })).toBeInTheDocument();
    expect(within(itens[1]).getByText("entrega-correios[.]top")).toBeInTheDocument();
    expect(within(itens[1]).queryByText(/Imita/)).not.toBeInTheDocument();
  });

  it("MU-04: mural vazio explica que ainda não há alertas", async () => {
    render(<TelaMural api={apiMural([[]])} />);
    expect(await screen.findByText(/Ainda não há alertas/)).toBeInTheDocument();
  });

  it('API-08: banco fora do ar mostra a mensagem e "Tentar de novo"', async () => {
    const usuario = userEvent.setup();
    const api = apiMural([
      new ErroApi(503, "BANCO_INDISPONIVEL", "O armazenamento está fora do ar agora."),
      ALERTAS,
    ]);
    render(<TelaMural api={api} />);
    expect(await screen.findByRole("alert")).toHaveTextContent("fora do ar");
    await usuario.click(screen.getByRole("button", { name: "Tentar de novo" }));
    expect(await screen.findAllByRole("listitem")).toHaveLength(2);
  });

  it("API-09: texto do alerta aparece como texto, nunca como HTML", async () => {
    render(<TelaMural api={apiMural([[{ ...ALERTAS[0], marca: INJECAO, aviso: INJECAO }]])} />);
    expect(await screen.findAllByText(INJECAO, { exact: false })).not.toHaveLength(0);
    expect(document.querySelector("img")).toBeNull();
  });
});

describe("MU-04: rota e navegação do mural", () => {
  afterEach(() => {
    window.location.hash = "";
  });

  const DETALHE: AnaliseDetalhe = {
    id: "a1",
    criada_em: "2026-12-12T15:30:00.000Z",
    texto: "https://itau-seguro-pix.com",
    url_analisada: "https://itau-seguro-pix.com",
    outras_urls: 0,
    veredito: {
      classificacao: "dangerous",
      confianca: 0.9,
      marca_imitada: "Itaú",
      motivos: ["O domínio imita o Itaú"],
      recomendacao: "Não clique.",
      sinais_de_manipulacao: false,
    },
    tokens_entrada: 0,
    tokens_saida: 0,
    custo_usd: 0,
    latencia_ms: 1000,
    tool_calls: [],
  };

  function apis(): { api: ApiAnalises; mural: ApiMural } {
    return {
      api: {
        criarAnalise: vi.fn(async () => DETALHE),
        listarAnalises: vi.fn(async () => [DETALHE]),
        obterAnalise: vi.fn(async () => DETALHE),
        apagarAnalise: vi.fn(async () => undefined),
      },
      mural: {
        criarProposta: vi.fn(async () => ({
          proposta_id: "p1",
          expira_em: "2026-12-14T15:45:00.000Z",
          previa: { dominio: "itau-seguro-pix[.]com", marca: "Itaú", aviso: "Aviso." },
        })),
        publicarNoMural: vi.fn(async () => ALERTAS[0]),
        listarMural: vi.fn(async () => ALERTAS),
      },
    };
  }

  it("MU-04: #/mural é a rota do mural", () => {
    expect(lerRota("#/mural")).toEqual({ tela: "mural" });
  });

  it("MU-04: com o mural habilitado, a navegação leva ao mural", async () => {
    const usuario = userEvent.setup();
    const { api, mural } = apis();
    render(<App api={api} apiMural={mural} muralHabilitado />);
    await usuario.click(screen.getByRole("link", { name: "Mural de golpes" }));
    expect(
      await screen.findByRole("heading", { level: 1, name: "Mural de golpes" }),
    ).toBeInTheDocument();
    expect(await screen.findAllByRole("listitem")).toHaveLength(2);
  });

  it("MU-01: com o mural habilitado, o detalhe oferece a publicação", async () => {
    window.location.hash = "#/analises/a1";
    const { api, mural } = apis();
    render(<App api={api} apiMural={mural} muralHabilitado />);
    expect(
      await screen.findByRole("button", { name: "Publicar alerta no mural" }),
    ).toBeInTheDocument();
  });

  it("MU-04: com o mural desligado, não há link nem tela do mural", async () => {
    window.location.hash = "#/mural";
    const { api, mural } = apis();
    render(<App api={api} apiMural={mural} muralHabilitado={false} />);
    expect(screen.queryByRole("link", { name: "Mural de golpes" })).not.toBeInTheDocument();
    expect(
      screen.getByRole("heading", { level: 1, name: "Esse link é golpe?" }),
    ).toBeInTheDocument();
    await waitFor(() => expect(mural.listarMural).not.toHaveBeenCalled());
  });

  it("MU-01: com o mural desligado, o detalhe não oferece a publicação", async () => {
    window.location.hash = "#/analises/a1";
    const { api, mural } = apis();
    render(<App api={api} apiMural={mural} muralHabilitado={false} />);
    await screen.findByText("Golpe");
    expect(
      screen.queryByRole("button", { name: "Publicar alerta no mural" }),
    ).not.toBeInTheDocument();
  });
});
