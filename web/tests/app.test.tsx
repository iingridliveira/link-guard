import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { App } from "../src/App";
import { lerRota } from "../src/rota";
import type { AnaliseDetalhe, ApiAnalises } from "../src/api/tipos";

const DETALHE: AnaliseDetalhe = {
  id: "a1",
  criada_em: "2026-12-12T15:30:00.000Z",
  texto: "Seu Pix foi bloqueado: https://itau-seguro-pix.com",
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

function apiFalsa(): ApiAnalises {
  const analise: Omit<AnaliseDetalhe, "tool_calls"> & { tool_calls?: unknown } = { ...DETALHE };
  delete analise.tool_calls;
  return {
    criarAnalise: vi.fn(async () => analise),
    listarAnalises: vi.fn(async () => [analise]),
    obterAnalise: vi.fn(async () => DETALHE),
    apagarAnalise: vi.fn(async () => undefined),
  };
}

async function irPara(hash: string) {
  await act(async () => {
    window.location.hash = hash;
    window.dispatchEvent(new HashChangeEvent("hashchange"));
  });
}

afterEach(() => {
  window.location.hash = "";
});

describe("lerRota", () => {
  it.each([
    ["", { tela: "analisar" }],
    ["#/", { tela: "analisar" }],
    ["#/historico", { tela: "historico" }],
    ["#/analises/a1", { tela: "detalhe", id: "a1" }],
    ["#/analises/a%2Fb", { tela: "detalhe", id: "a/b" }],
    ["#/analises/%E0%A4%A", { tela: "analisar" }],
    ["#/qualquer-coisa", { tela: "analisar" }],
  ])("%s → %o", (hash, rota) => expect(lerRota(hash)).toEqual(rota));
});

describe("App", () => {
  it("mostra o título da página", () => {
    render(<App api={apiFalsa()} />);
    expect(
      screen.getByRole("heading", { level: 1, name: /esse link é golpe/i }),
    ).toBeInTheDocument();
  });

  it("I8a: a barra mostra a marca Link Guard, que leva à análise, com o símbolo só decorativo", () => {
    render(<App api={apiFalsa()} />);
    const marca = screen.getByRole("link", { name: "Link Guard" });
    expect(marca).toHaveAttribute("href", "#/");
    expect(marca.querySelector("svg")).toHaveAttribute("aria-hidden", "true");
    const barra = marca.closest("header");
    expect(barra).not.toBeNull();
    expect(within(barra as HTMLElement).getByRole("navigation")).toBeInTheDocument();
  });

  it("I8a: formulário e aviso de envio estão disponíveis já na primeira renderização, antes da cena", () => {
    const { container } = render(<App api={apiFalsa()} />);
    const campo = screen.getByRole("textbox", { name: "Mensagem recebida" });
    expect(screen.getByRole("button", { name: "Analisar" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Detalhes de privacidade" })).toBeInTheDocument();
    expect(campo).toHaveAccessibleDescription(/serviço de IA externo/);

    const cena = container.querySelector(".cena");
    expect(cena).toHaveAttribute("aria-hidden", "true");
    // A ferramenta vem antes da cena na ordem de leitura e de tabulação.
    expect(campo.compareDocumentPosition(cena as Node) & Node.DOCUMENT_POSITION_FOLLOWING).toBe(
      Node.DOCUMENT_POSITION_FOLLOWING,
    );
  });

  it("HI-02: o link Histórico abre a lista e marca a página atual", async () => {
    const api = apiFalsa();
    render(<App api={api} />);
    const nav = screen.getByRole("navigation");
    expect(within(nav).getByRole("link", { name: "Analisar" })).toHaveAttribute(
      "aria-current",
      "page",
    );

    await userEvent.click(within(nav).getByRole("link", { name: "Histórico" }));
    await irPara("#/historico");

    expect(await screen.findByRole("heading", { level: 1, name: /histórico/i })).toHaveFocus();
    expect(await screen.findByText("https://itau-seguro-pix.com")).toBeInTheDocument();
    expect(within(nav).getByRole("link", { name: "Histórico" })).toHaveAttribute(
      "aria-current",
      "page",
    );
    expect(api.listarAnalises).toHaveBeenCalled();
  });

  it("HI-03: o endereço #/analises/<id> abre o detalhe dessa análise", async () => {
    window.location.hash = "#/analises/a1";
    const api = apiFalsa();
    render(<App api={api} />);
    expect(await screen.findByRole("heading", { level: 1, name: /detalhe/i })).toBeInTheDocument();
    expect(await screen.findByText("Golpe")).toBeInTheDocument();
    expect(api.obterAnalise).toHaveBeenCalledWith("a1", expect.any(AbortSignal));
  });

  it("HI-06: depois de apagar, volta ao histórico e anuncia que apagou", async () => {
    window.location.hash = "#/analises/a1";
    const api = apiFalsa();
    const usuario = userEvent.setup();
    render(<App api={api} />);

    await usuario.click(await screen.findByRole("button", { name: "Apagar análise" }));
    await usuario.click(screen.getByRole("button", { name: "Sim, apagar" }));
    await irPara(window.location.hash);

    await waitFor(() => expect(window.location.hash).toBe("#/historico"));
    expect(
      await screen.findByRole("heading", { level: 1, name: /histórico/i }),
    ).toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent("Análise apagada.");
  });
});
