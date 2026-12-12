import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { TelaHistorico } from "../src/componentes/TelaHistorico";
import { ErroApi, type Analise, type ApiAnalises, type Classificacao } from "../src/api/tipos";

function analise(
  id: string,
  url: string,
  classificacao: Classificacao,
  criada_em: string,
): Analise {
  return {
    id,
    criada_em,
    texto: `mensagem com ${url}`,
    url_analisada: url,
    outras_urls: 0,
    veredito: {
      classificacao,
      confianca: 0.9,
      marca_imitada: null,
      motivos: ["motivo"],
      recomendacao: "recomendação",
      sinais_de_manipulacao: false,
    },
    tokens_entrada: 0,
    tokens_saida: 0,
    custo_usd: 0,
    latencia_ms: 1000,
  };
}

const RECENTE = analise(
  "b2",
  "https://itau-seguro-pix.com",
  "dangerous",
  "2026-12-12T15:30:00.000Z",
);
const ANTIGA = analise("a1", "https://www.google.com", "safe", "2026-12-10T09:00:00.000Z");

type Resposta = Analise[] | ErroApi;

function apiLista(respostas: Resposta[]) {
  let chamadas = 0;
  let liberar: (() => void) | null = null;
  const api: Pick<ApiAnalises, "listarAnalises"> = {
    listarAnalises: () => {
      const r = respostas[Math.min(chamadas, respostas.length - 1)];
      chamadas++;
      return new Promise((resolve, reject) => {
        liberar = () => (r instanceof ErroApi ? reject(r) : resolve(r));
      });
    },
  };
  return {
    api,
    responder: () => liberar?.(),
    get chamadas() {
      return chamadas;
    },
  };
}

function renderizar(respostas: Resposta[], aviso?: string) {
  const ctl = apiLista(respostas);
  render(<TelaHistorico api={ctl.api} aviso={aviso} />);
  return ctl;
}

describe("HI-02: histórico", () => {
  it("HI-02: mostra o carregamento enquanto a API não responde", () => {
    renderizar([[RECENTE]]);
    expect(screen.getByRole("heading", { level: 1, name: /histórico/i })).toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent(/carregando/i);
  });

  it("HI-02: lista as análises na ordem da API, com link, veredito e data", async () => {
    const ctl = renderizar([[RECENTE, ANTIGA]]);
    ctl.responder();

    const itens = await screen.findAllByRole("listitem");
    expect(itens).toHaveLength(2);
    expect(itens[0]).toHaveTextContent("https://itau-seguro-pix.com");
    expect(itens[0]).toHaveTextContent("Golpe");
    expect(itens[1]).toHaveTextContent("https://www.google.com");
    expect(itens[1]).toHaveTextContent("Parece seguro");

    const link = within(itens[0]).getByRole("link");
    expect(link).toHaveAttribute("href", "#/analises/b2");
    expect(within(itens[0]).getByText(/12\/12\/2026/)).toHaveAttribute(
      "datetime",
      "2026-12-12T15:30:00.000Z",
    );
  });

  it("HI-02: mostra no máximo 50 análises", async () => {
    const muitas = Array.from({ length: 60 }, (_, i) =>
      analise(`id${i}`, `https://x${i}.com`, "safe", "2026-12-12T12:00:00.000Z"),
    );
    const ctl = renderizar([muitas]);
    ctl.responder();
    expect(await screen.findAllByRole("listitem")).toHaveLength(50);
  });

  it("HI-02: sem análises, explica e leva para a tela de análise", async () => {
    const ctl = renderizar([[]]);
    ctl.responder();
    expect(await screen.findByText(/ainda não analisou/i)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /analisar uma mensagem/i })).toHaveAttribute(
      "href",
      "#/",
    );
  });

  it("API-09: o link vindo da API aparece como texto, nunca como HTML", async () => {
    const perigoso = analise(
      "c3",
      'https://x.com/"><img src=x onerror=alert(1)>',
      "suspicious",
      "2026-12-12T12:00:00.000Z",
    );
    const ctl = renderizar([[perigoso]]);
    ctl.responder();
    expect(await screen.findByText(/<img src=x onerror=alert\(1\)>/)).toBeInTheDocument();
    expect(document.querySelector("img")).toBeNull();
  });

  it("mostra o aviso recebido (ex.: análise apagada) numa região anunciada", () => {
    renderizar([[RECENTE]], "Análise apagada.");
    expect(screen.getByRole("status")).toHaveTextContent("Análise apagada.");
  });
});

describe("HI-04: banco indisponível no histórico", () => {
  it("HI-04: mostra a mensagem sem quebrar a página e permite tentar de novo", async () => {
    const ctl = renderizar([
      new ErroApi(503, "BANCO_INDISPONIVEL", "O armazenamento está fora do ar agora."),
      [RECENTE],
    ]);
    ctl.responder();

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "O armazenamento está fora do ar agora.",
    );
    expect(screen.getByRole("heading", { level: 1, name: /histórico/i })).toBeInTheDocument();

    await userEvent.click(screen.getByRole("button", { name: "Tentar de novo" }));
    ctl.responder();
    expect(await screen.findByText("https://itau-seguro-pix.com")).toBeInTheDocument();
    expect(ctl.chamadas).toBe(2);
  });
});
