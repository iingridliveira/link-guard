import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { TelaAnalise } from "../src/componentes/TelaAnalise";
import { ErroApi, type Analise, type ApiAnalises, type Veredito } from "../src/api/tipos";

const MENSAGEM = "Seu Pix foi bloqueado! Regularize agora: https://itau-seguro-pix.com/cpf";

function analise(veredito: Partial<Veredito> = {}, extra: Partial<Analise> = {}): Analise {
  return {
    id: "0b6f6a4e-2a1c-4d8e-9a43-3c1f0d5e7a10",
    criada_em: "2026-12-12T12:00:00.000Z",
    texto: MENSAGEM,
    url_analisada: "https://itau-seguro-pix.com/cpf",
    outras_urls: 0,
    veredito: {
      classificacao: "dangerous",
      confianca: 0.92,
      marca_imitada: "Itaú",
      motivos: ["O domínio imita o Itaú", "Foi registrado há 3 dias"],
      recomendacao: "Não clique no link. Fale com o banco pelo app oficial.",
      sinais_de_manipulacao: false,
      ...veredito,
    },
    tokens_entrada: 100,
    tokens_saida: 50,
    custo_usd: 0.0001,
    latencia_ms: 1200,
    ...extra,
  };
}

/** API falsa que só responde quando o teste mandar. */
function apiControlada() {
  let resolver: (a: Analise) => void = () => {};
  const textos: string[] = [];
  const api: Pick<ApiAnalises, "criarAnalise"> = {
    criarAnalise: (texto) => {
      textos.push(texto);
      return new Promise<Analise>((r) => {
        resolver = r;
      });
    },
  };
  return { api, textos, responder: (a: Analise) => resolver(a) };
}

async function enviar(texto = MENSAGEM) {
  const usuario = userEvent.setup();
  await usuario.click(screen.getByLabelText(/mensagem recebida/i));
  await usuario.paste(texto); // a pessoa cola a mensagem; digitar letra a letra deixava o teste lento
  await usuario.click(screen.getByRole("button", { name: /analisar/i }));
  return usuario;
}

describe("TelaAnalise: formulário", () => {
  it("o campo tem rótulo visível e o botão envia o texto digitado para a API", async () => {
    const { api, textos } = apiControlada();
    render(<TelaAnalise api={api} />);
    await enviar();
    expect(textos).toEqual([MENSAGEM]);
  });

  it("ADR-0001: antes de enviar, avisa para onde a mensagem vai e pede para apagar dados pessoais", () => {
    const { api, textos } = apiControlada();
    render(<TelaAnalise api={api} />);

    const campo = screen.getByLabelText("Mensagem recebida");
    const descricao = (campo.getAttribute("aria-describedby") ?? "")
      .split(" ")
      .map((id) => document.getElementById(id)?.textContent ?? "")
      .join(" ");

    expect(descricao).toMatch(/mensagem inteira é enviada ao servidor do Link Guard/);
    // API-11 apaga só o texto em 30 dias; o link (url_analisada) e o resultado ficam.
    expect(descricao).toMatch(/texto é apagado em 30 dias; o link e o resultado ficam guardados/);
    expect(descricao).toMatch(/serviço de IA externo/);
    expect(descricao).toMatch(/Apague dados pessoais/);
    expect(textos).toEqual([]);
  });

  it("ADR-0001: ao lado do aviso, link para os detalhes de privacidade, em nova aba", () => {
    const { api } = apiControlada();
    render(<TelaAnalise api={api} />);

    const link = screen.getByRole("link", { name: /Detalhes de privacidade/ });
    expect(link).toHaveAttribute(
      "href",
      "https://github.com/iingridliveira/link-guard/blob/main/docs/PRIVACIDADE.md",
    );
    expect(link).toHaveAttribute("target", "_blank");
    expect(link).toHaveAttribute("rel", "noopener noreferrer");
  });

  it("vazio ou só com espaços: botão desabilitado, com o motivo, e nada é enviado", async () => {
    const { api, textos } = apiControlada();
    render(<TelaAnalise api={api} />);
    const usuario = userEvent.setup();
    const campo = screen.getByLabelText(/mensagem recebida/i);
    const botao = screen.getByRole("button", { name: "Analisar" });
    expect(botao).toBeDisabled();
    expect(botao).toHaveAccessibleDescription(/cole uma mensagem/i);

    await usuario.type(campo, "   ");
    expect(botao).toBeDisabled();
    fireEvent.submit(campo.closest("form")!);
    expect(textos).toEqual([]);

    await usuario.type(campo, "oi");
    expect(botao).toBeEnabled();
  });

  it("AL-08: o contador conta um emoji como um caractere, como a API", async () => {
    const { api } = apiControlada();
    render(<TelaAnalise api={api} />);
    const usuario = userEvent.setup();
    await usuario.click(screen.getByLabelText(/mensagem recebida/i));
    await usuario.paste("a\u{1F680}");
    expect(screen.getByText("2/5.000")).toBeInTheDocument();
  });
});

describe("API-13: reenvio depois de uma demora", () => {
  it("API-13: o mesmo texto só é reenviado depois de confirmar", async () => {
    let chamadas = 0;
    const api = {
      criarAnalise: () => {
        chamadas++;
        return Promise.reject(new ErroApi(0, "DEMOROU", "O servidor demorou."));
      },
    };
    render(<TelaAnalise api={api} />);
    const usuario = await enviar();
    await screen.findByRole("alert");

    await usuario.click(screen.getByRole("button", { name: "Analisar" }));
    expect(chamadas).toBe(1);
    expect(screen.getByRole("status")).toHaveTextContent(/pode estar no histórico/i);

    await usuario.click(screen.getByRole("button", { name: "Enviar mesmo assim" }));
    expect(chamadas).toBe(2);
  });

  it("API-13: cancelar por edição e voltar ao mesmo texto também pede confirmação", async () => {
    const { api, textos } = apiControlada();
    render(<TelaAnalise api={api} />);
    const usuario = await enviar();
    await usuario.type(screen.getByLabelText(/mensagem recebida/i), "x{Backspace}");
    await usuario.click(screen.getByRole("button", { name: "Analisar" }));
    expect(textos).toHaveLength(1);
    expect(screen.getByRole("button", { name: "Enviar mesmo assim" })).toBeEnabled();
  });
});

describe("o resultado é sempre o da mensagem no campo", () => {
  it("AL-10: editar durante a espera descarta a resposta da mensagem anterior", async () => {
    const { api, responder } = apiControlada();
    render(<TelaAnalise api={api} />);
    const usuario = await enviar();
    const campo = screen.getByLabelText(/mensagem recebida/i);
    await usuario.clear(campo);
    await usuario.paste("https://example.net/b");
    await act(async () => responder(analise()));

    expect(campo).toHaveValue("https://example.net/b");
    expect(screen.queryByRole("heading", { name: /resultado/i })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Analisar" })).toBeEnabled();
    expect(screen.getByText(/envio anterior pode ter sido concluído/i)).toBeInTheDocument();
  });

  it("API-13: depois de uma demora, editar mantém o aviso do histórico até o próximo envio", async () => {
    const api = {
      criarAnalise: () => Promise.reject(new ErroApi(0, "DEMOROU", "O servidor demorou.")),
    };
    render(<TelaAnalise api={api} />);
    const usuario = await enviar();
    await screen.findByRole("alert");
    await usuario.type(screen.getByLabelText(/mensagem recebida/i), "x");
    expect(screen.getByText(/envio anterior pode ter sido concluído/i)).toBeInTheDocument();
    await usuario.click(screen.getByRole("button", { name: "Analisar" }));
    expect(screen.queryByText(/envio anterior pode ter sido/i)).not.toBeInTheDocument();
  });

  it("AL-10: editar depois do resultado tira o veredito da tela", async () => {
    const { api, responder } = apiControlada();
    render(<TelaAnalise api={api} />);
    const usuario = await enviar();
    responder(analise());
    await screen.findByRole("heading", { name: /resultado/i });
    await usuario.type(screen.getByLabelText(/mensagem recebida/i), "x");
    expect(screen.queryByRole("heading", { name: /resultado/i })).not.toBeInTheDocument();
  });
});

describe("AL-06: carregamento com etapas", () => {
  it("AL-06: mostra o carregamento e as etapas já concluídas enquanto a API não responde", async () => {
    const { api } = apiControlada();
    render(<TelaAnalise api={api} />);
    await enviar();

    const progresso = screen.getByRole("status", { name: /andamento da análise/i });
    expect(progresso).toHaveAttribute("aria-busy", "true");
    const etapas = within(progresso).getAllByRole("listitem");
    expect(etapas).toHaveLength(3);
    expect(etapas[0]).toHaveTextContent(/link encontrado/i);
    expect(etapas[0]).toHaveTextContent(/itau-seguro-pix\.com/);
    expect(etapas[0]).toHaveTextContent(/concluída/i);
    expect(etapas[1]).toHaveTextContent(/verificação rápida/i);
    expect(etapas[1]).toHaveTextContent(/concluída/i);
    expect(etapas[2]).toHaveTextContent(/análise completa/i);
    expect(etapas[2]).toHaveTextContent(/em andamento/i);
    expect(screen.getByRole("button", { name: /analisando/i })).toBeDisabled();
  });

  it("AL-06: as etapas somem quando o resultado chega", async () => {
    const { api, responder } = apiControlada();
    render(<TelaAnalise api={api} />);
    await enviar();
    responder(analise());
    await screen.findByRole("heading", { name: /resultado/i });
    expect(screen.queryByRole("status", { name: /andamento da análise/i })).not.toBeInTheDocument();
  });
});

describe("AL-05: veredito", () => {
  it("AL-05: mostra classificação, confiança, marca imitada, motivos e recomendação", async () => {
    const { api, responder } = apiControlada();
    render(<TelaAnalise api={api} />);
    await enviar();
    responder(analise());

    const titulo = await screen.findByRole("heading", { name: /resultado/i });
    const resultado = titulo.closest("section");
    if (!resultado) throw new Error("resultado sem <section>");
    const r = within(resultado);
    expect(r.getByText("Golpe")).toBeInTheDocument();
    expect(r.getByText(/92%/)).toBeInTheDocument();
    expect(r.getByText(/imita a marca/i)).toHaveTextContent("Imita a marca: Itaú");
    const motivos = r.getByRole("list", { name: /motivos/i });
    expect(
      within(motivos)
        .getAllByRole("listitem")
        .map((li) => li.textContent),
    ).toEqual(["O domínio imita o Itaú", "Foi registrado há 3 dias"]);
    expect(r.getByText(/fale com o banco pelo app oficial/i)).toBeInTheDocument();
    expect(r.getByText("https://itau-seguro-pix.com/cpf")).toBeInTheDocument();
  });

  it("AL-05: move o foco para o resultado, para leitor de tela e teclado", async () => {
    const { api, responder } = apiControlada();
    render(<TelaAnalise api={api} />);
    await enviar();
    responder(analise());
    const titulo = await screen.findByRole("heading", { name: /resultado/i });
    // o foco vem do useEffect, que pode rodar depois do findByRole (CI mais lento)
    await waitFor(() => expect(titulo).toHaveFocus());
  });

  it.each([
    ["dangerous", "Golpe"],
    ["suspicious", "Suspeito"],
    ["safe", "Parece seguro"],
    ["inconclusive", "Não deu para concluir"],
    ["refused", "Pedido recusado"],
  ] as const)('AL-05: %s aparece como "%s"', async (classificacao, rotulo) => {
    const { api, responder } = apiControlada();
    render(<TelaAnalise api={api} />);
    await enviar();
    responder(analise({ classificacao }));
    await screen.findByRole("heading", { name: /resultado/i });
    expect(screen.getByText(rotulo)).toBeInTheDocument();
  });

  it("AL-05: sem marca imitada, não mostra a linha de marca; e no máximo 5 motivos", async () => {
    const { api, responder } = apiControlada();
    render(<TelaAnalise api={api} />);
    await enviar();
    responder(
      analise({ marca_imitada: null, motivos: ["1", "2", "3", "4", "5", "6"] }, { outras_urls: 2 }),
    );
    await screen.findByRole("heading", { name: /resultado/i });
    expect(screen.queryByText(/imita a marca/i)).not.toBeInTheDocument();
    expect(
      within(screen.getByRole("list", { name: /motivos/i })).getAllByRole("listitem"),
    ).toHaveLength(5);
    expect(screen.getByText(/mais 2 links/i)).toBeInTheDocument();
  });

  it("avisa quando houve tentativa de manipulação na página", async () => {
    const { api, responder } = apiControlada();
    render(<TelaAnalise api={api} />);
    await enviar();
    responder(analise({ sinais_de_manipulacao: true }));
    expect(await screen.findByText(/tentou manipular/i)).toBeInTheDocument();
  });
});

describe("API-09: texto do agente aparece como texto, nunca como HTML", () => {
  it("API-09: motivos, recomendação e marca com HTML são exibidos literalmente", async () => {
    const ataque = '<img src=x onerror="alert(1)">';
    const { api, responder } = apiControlada();
    const { container } = render(<TelaAnalise api={api} />);
    await enviar();
    responder(analise({ motivos: [ataque], recomendacao: ataque, marca_imitada: ataque }));
    await screen.findByRole("heading", { name: /resultado/i });

    expect(container.querySelector("img")).toBeNull();
    expect(screen.getAllByText(ataque, { exact: false }).length).toBeGreaterThanOrEqual(3);
  });
});
