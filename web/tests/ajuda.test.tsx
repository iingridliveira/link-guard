import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { App } from "../src/App";
import { criarApiSimulada } from "../src/api/simulada";
import type { ApiAnalises } from "../src/api/tipos";
import { OutrosLinks } from "../src/componentes/OutrosLinks";
import { TelaAjuda } from "../src/componentes/TelaAjuda";

afterEach(() => {
  window.location.hash = "";
});

describe("AL-12: já caí no golpe", () => {
  it("AL-12: abre pelo menu sem chamar a API, leva o foco ao caso e não promete devolução", async () => {
    const api = {
      criarAnalise: vi.fn(),
      listarAnalises: vi.fn(),
      buscarAnalise: vi.fn(),
      apagarAnalise: vi.fn(),
    } as unknown as ApiAnalises;
    render(<App api={api} muralHabilitado={false} />);
    const usuario = userEvent.setup();
    await usuario.click(screen.getByRole("link", { name: "Já caí no golpe" }));
    expect(
      await screen.findByRole("heading", { level: 1, name: /já caí no golpe/i }),
    ).toHaveFocus();

    await usuario.click(screen.getByRole("button", { name: "Fiz um Pix" }));
    expect(screen.getByRole("heading", { name: "Fiz um Pix" })).toHaveFocus();
    const caso = screen.getByRole("region", { name: "Fiz um Pix" });
    expect(within(caso).getByText(/conteste a transação/i)).toBeInTheDocument();
    expect(within(caso).getByText(/devolução não é garantida/i)).toBeInTheDocument();
    expect(screen.queryByRole("textbox")).not.toBeInTheDocument();
    for (const chamada of Object.values(api)) expect(chamada).not.toHaveBeenCalled();
  });
});

describe("AL-12: cada situação tem sua orientação", () => {
  it.each([
    ["Passei senha ou código", /troque a senha/i],
    ["Passei os dados do cartão", /o MED não vale para cartão/i],
    ["Instalei um aplicativo", /desligue o wi-fi/i],
    ["Só cliquei no link", /não informe dados nem instale nada/i],
  ])("AL-12: %s", (titulo, orientacao) => {
    render(<TelaAjuda />);
    const caso = screen.getByRole("region", { name: titulo });
    expect(within(caso).getByText(orientacao)).toBeInTheDocument();
  });
});

describe("AL-13: outros links da mensagem", () => {
  it("AL-12/AL-13: depois do resultado, a tela avisa do outro link e leva à ajuda", async () => {
    const api = criarApiSimulada({ atrasoMs: 0, cenario: "vazio" });
    render(<App api={api} muralHabilitado={false} />);
    const usuario = userEvent.setup();
    await usuario.click(screen.getByLabelText(/mensagem recebida/i));
    await usuario.paste(`Veja ${OFICIAL} e regularize em ${GOLPE}`);
    await usuario.click(screen.getByRole("button", { name: "Analisar" }));
    expect(await screen.findByText(/há sinais de golpe em outro link/i)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /veja o que fazer agora/i })).toHaveAttribute(
      "href",
      "#/ajuda",
    );
  });

  const OFICIAL = "https://www.itau.com.br/";
  const GOLPE = "https://itau-seguro-pix.com/cpf";

  it("AL-13: link de golpe depois de um legítimo é avisado, sem virar link clicável", () => {
    render(<OutrosLinks texto={`Veja ${OFICIAL} e regularize em ${GOLPE}`} />);
    expect(screen.getByText(/há sinais de golpe em outro link/i)).toBeInTheDocument();
    expect(screen.getByText(GOLPE)).toBeInTheDocument();
    expect(screen.getByText(/para a análise completa, cole um link por vez/i)).toBeInTheDocument();
    expect(screen.queryByRole("link")).not.toBeInTheDocument();
  });

  it("AL-13: sem sinais, não afirma que os links são seguros", () => {
    render(<OutrosLinks texto={`${GOLPE} ${OFICIAL}`} />);
    expect(screen.getByText(/isso não garante que sejam seguros/i)).toBeInTheDocument();
  });

  it("AL-13: um link só, ou o mesmo repetido, não mostra nada", () => {
    const { container } = render(<OutrosLinks texto={`${GOLPE} ${GOLPE}`} />);
    expect(container).toBeEmptyDOMElement();
  });
});
