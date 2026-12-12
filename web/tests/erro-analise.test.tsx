import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { TelaAnalise } from "../src/componentes/TelaAnalise";
import { ErroApi, type Analise, type ApiAnalises } from "../src/api/tipos";

const MENSAGEM = "Seu Pix foi bloqueado! Regularize: https://itau-seguro-pix.com/cpf";

const ANALISE: Analise = {
  id: "0b6f6a4e-2a1c-4d8e-9a43-3c1f0d5e7a10",
  criada_em: "2026-12-12T12:00:00.000Z",
  texto: MENSAGEM,
  url_analisada: "https://itau-seguro-pix.com/cpf",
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
  latencia_ms: 0,
};

/** API que responde, em ordem, com cada item da lista (ErroApi é lançado). */
function apiEmSequencia(respostas: Array<Analise | ErroApi>) {
  const chamadas: string[] = [];
  const api: ApiAnalises = {
    criarAnalise: async (texto) => {
      chamadas.push(texto);
      const r = respostas[chamadas.length - 1];
      if (r === undefined) throw new Error("resposta não prevista");
      if (r instanceof ErroApi) throw r;
      return r;
    },
  };
  return { api, chamadas };
}

async function enviar(usuario = userEvent.setup()) {
  await usuario.click(screen.getByLabelText(/mensagem recebida/i));
  await usuario.paste(MENSAGEM); // a pessoa cola a mensagem; digitar letra a letra deixava o teste lento
  await usuario.click(screen.getByRole("button", { name: /^analisar/i }));
  return usuario;
}

afterEach(() => {
  vi.useRealTimers();
});

describe("AL-10: falha na análise", () => {
  it("AL-10: mostra erro.mensagem sem perder o texto digitado", async () => {
    const { api } = apiEmSequencia([
      new ErroApi(
        503,
        "LLM_INDISPONIVEL",
        "A análise está indisponível agora. Tente de novo em instantes.",
      ),
    ]);
    render(<TelaAnalise api={api} />);
    await enviar();

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "A análise está indisponível agora. Tente de novo em instantes.",
    );
    expect(screen.getByLabelText(/mensagem recebida/i)).toHaveValue(MENSAGEM);
  });

  it.each([
    [503, "LLM_INDISPONIVEL"],
    [503, "BANCO_INDISPONIVEL"],
    [0, "SEM_CONEXAO"],
  ])(
    'AL-10/API-08: %i %s oferece "Tentar de novo", que reenvia o mesmo texto',
    async (status, codigo) => {
      const { api, chamadas } = apiEmSequencia([
        new ErroApi(status, codigo, "Fora do ar."),
        ANALISE,
      ]);
      render(<TelaAnalise api={api} />);
      const usuario = await enviar();

      await usuario.click(await screen.findByRole("button", { name: "Tentar de novo" }));

      expect(await screen.findByRole("heading", { name: /resultado/i })).toBeInTheDocument();
      expect(chamadas).toEqual([MENSAGEM, MENSAGEM]);
      expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    },
  );

  it.each([
    [400, "SEM_LINK", "Não encontrei nenhum link para analisar."],
    [400, "TEXTO_LONGO", "O texto é longo demais. Envie até 5.000 caracteres."],
    [400, "CORPO_INVALIDO", "Não foi possível ler o pedido."],
    [500, "ERRO_INTERNO", "Ocorreu um erro inesperado."],
  ])(
    "AL-10/API-08: %i %s mostra a mensagem e não oferece nova tentativa",
    async (status, codigo, mensagem) => {
      const { api } = apiEmSequencia([new ErroApi(status, codigo, mensagem)]);
      render(<TelaAnalise api={api} />);
      await enviar();

      expect(await screen.findByRole("alert")).toHaveTextContent(mensagem);
      expect(screen.queryByRole("button", { name: /tentar de novo/i })).not.toBeInTheDocument();
    },
  );

  it('API-08: 429 só libera "Tentar de novo" depois do Retry-After', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const { api, chamadas } = apiEmSequencia([
      new ErroApi(429, "LIMITE_EXCEDIDO", "Muitos pedidos em pouco tempo.", 30),
      ANALISE,
    ]);
    render(<TelaAnalise api={api} />);
    const usuario = await enviar(userEvent.setup({ advanceTimers: vi.advanceTimersByTime }));

    const botao = await screen.findByRole("button", { name: /tentar de novo em \d+ s/i });
    expect(botao).toBeDisabled();

    await act(async () => {
      vi.advanceTimersByTime(31_000);
    });
    const liberado = screen.getByRole("button", { name: "Tentar de novo" });
    expect(liberado).toBeEnabled();
    await usuario.click(liberado);
    expect(await screen.findByRole("heading", { name: /resultado/i })).toBeInTheDocument();
    expect(chamadas).toHaveLength(2);
  });

  it("uma nova análise depois do erro limpa a mensagem de erro", async () => {
    const { api } = apiEmSequencia([
      new ErroApi(400, "SEM_LINK", "Não encontrei nenhum link para analisar."),
      ANALISE,
    ]);
    render(<TelaAnalise api={api} />);
    const usuario = await enviar();
    await screen.findByRole("alert");
    await usuario.click(screen.getByRole("button", { name: /^analisar/i }));
    await screen.findByRole("heading", { name: /resultado/i });
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });
});
