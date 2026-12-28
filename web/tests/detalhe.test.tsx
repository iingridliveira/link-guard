import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { TelaDetalhe } from "../src/componentes/TelaDetalhe";
import { ErroApi, type AnaliseDetalhe, type ApiAnalises } from "../src/api/tipos";

const INJECAO = "<img src=x onerror=alert(1)>";

function detalhe(extra: Partial<AnaliseDetalhe> = {}): AnaliseDetalhe {
  return {
    id: "a1",
    criada_em: "2026-12-12T15:30:00.000Z",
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
    latencia_ms: 4200,
    // fora de ordem de propósito: a tela ordena por `ordem`
    tool_calls: [
      {
        ordem: 2,
        tool: "consultar_registro",
        argumentos: { dominio: "itau-seguro-pix.com" },
        resultado_resumo: "RDAP indisponível",
        ok: false,
        latencia_ms: 5000,
      },
      {
        ordem: 1,
        tool: "analisar_url",
        argumentos: { url: "https://itau-seguro-pix.com" },
        resultado_resumo: "Regras locais: dangerous.",
        ok: true,
        latencia_ms: 3,
      },
    ],
    ...extra,
  };
}

type Api = Pick<ApiAnalises, "obterAnalise" | "apagarAnalise">;

function renderizar(
  obter: Array<AnaliseDetalhe | ErroApi>,
  apagar: Array<undefined | ErroApi> = [undefined],
) {
  let nObter = 0;
  let nApagar = 0;
  const api: Api = {
    obterAnalise: vi.fn(async () => {
      const r = obter[Math.min(nObter++, obter.length - 1)];
      if (r instanceof ErroApi) throw r;
      return r;
    }),
    apagarAnalise: vi.fn(async () => {
      const r = apagar[Math.min(nApagar++, apagar.length - 1)];
      if (r instanceof ErroApi) throw r;
    }),
  };
  const aoApagar = vi.fn();
  render(<TelaDetalhe api={api} id="a1" aoApagar={aoApagar} />);
  return { api, aoApagar };
}

describe("HI-03: detalhe da análise", () => {
  it("HI-03: mostra o veredito e o texto enviado", async () => {
    const { api } = renderizar([detalhe()]);
    expect(await screen.findByText("Golpe")).toBeInTheDocument();
    expect(screen.getByText("O domínio imita o Itaú")).toBeInTheDocument();
    expect(
      screen.getByText("Seu Pix foi bloqueado: https://itau-seguro-pix.com"),
    ).toBeInTheDocument();
    expect(api.obterAnalise).toHaveBeenCalledWith("a1", expect.any(AbortSignal));
  });

  it("AL-12: o resultado aberto pelo histórico também leva à ajuda", async () => {
    renderizar([detalhe()]);
    expect(await screen.findByRole("link", { name: /veja o que fazer agora/i })).toHaveAttribute(
      "href",
      "#/ajuda",
    );
  });

  it("HI-03: linha do tempo em ordem, com tool, argumentos, resultado, situação e latência", async () => {
    renderizar([detalhe()]);
    const linha = await screen.findByRole("list", { name: /como o agente chegou/i });
    const passos = within(linha).getAllByRole("listitem");
    expect(passos).toHaveLength(2);

    expect(passos[0]).toHaveTextContent("analisar_url");
    expect(passos[0]).toHaveTextContent('"url": "https://itau-seguro-pix.com"');
    expect(passos[0]).toHaveTextContent("Regras locais: dangerous.");
    expect(passos[0]).toHaveTextContent(/deu certo/i);
    expect(passos[0]).toHaveTextContent("3 ms");

    expect(passos[1]).toHaveTextContent("consultar_registro");
    expect(passos[1]).toHaveTextContent(/falhou/i);
    expect(passos[1]).toHaveTextContent("RDAP indisponível");
    expect(passos[1]).toHaveTextContent(/5[.,\s]?000 ms/);
  });

  it.each([
    [
      "consultar_registro",
      true,
      '{"ok":true,"dados":{"idade_dias":1}}',
      "Domínio registrado há 1 dia.",
    ],
    ["registrar_veredito", true, '{"ok":true,"dados":"ok"}', "Veredito registrado."],
    [
      "analisar_url",
      true,
      '{"ok":true,"dados":{"classificacao":"dangerous"}}',
      "As regras locais encontraram sinais fortes de golpe.",
    ],
    [
      "buscar_marca",
      true,
      '{"ok":true,"dados":{"encontrada":false}}',
      "Nenhuma marca do catálogo corresponde à busca.",
    ],
    [
      "consultar_certificados",
      true,
      '{"ok":true,"dados":{"dias_desde_primeiro":2}}',
      "Primeiro certificado emitido há 2 dias.",
    ],
    [
      "ler_pagina",
      true,
      '{"ok":true,"dados":{"instrucoes_suspeitas":true}}',
      "A página tentou dar instruções ao agente.",
    ],
    [
      "ler_pagina",
      true,
      '{"ok":true,"dados":{"tem_formulario_senha":true}}',
      "Página lida: há um formulário que pede senha.",
    ],
    ["ler_pagina", true, '{"ok":true,"dados":{"texto":"cort…', "Consulta concluída."],
    ["ler_pagina", false, '{"ok":false,"erro":"x"}', "Não foi possível concluir esta consulta."],
  ])(
    "HI-03: %s (ok=%s) mostra uma frase, com o JSON só no resultado técnico",
    async (tool, ok, bruto, frase) => {
      const chamada = {
        ordem: 1,
        tool,
        argumentos: {},
        resultado_resumo: bruto,
        ok,
        latencia_ms: 1,
      };
      renderizar([detalhe({ tool_calls: [chamada] })]);
      const visivel = await screen.findByText(frase);
      expect(visivel).toHaveClass("passo__resultado");
      expect(screen.getByText("Resultado técnico").closest("details")).toHaveTextContent(bruto);
    },
  );

  it("HI-03: sem tool calls, explica em vez de mostrar uma lista vazia", async () => {
    renderizar([detalhe({ tool_calls: [] })]);
    expect(await screen.findByText(/nenhuma consulta registrada/i)).toBeInTheDocument();
  });

  it("API-11: texto apagado pela retenção aparece como aviso", async () => {
    renderizar([detalhe({ texto: null })]);
    expect(await screen.findByText(/texto foi apagado/i)).toBeInTheDocument();
  });

  it("API-09: argumentos e resultado das tools aparecem como texto, nunca como HTML", async () => {
    renderizar([
      detalhe({
        tool_calls: [
          {
            ordem: 1,
            tool: "ler_pagina",
            argumentos: { url: INJECAO },
            resultado_resumo: INJECAO,
            ok: true,
            latencia_ms: 10,
          },
        ],
      }),
    ]);
    const linha = await screen.findByRole("list", { name: /como o agente chegou/i });
    expect(linha.textContent).toContain(INJECAO);
    expect(document.querySelector("img")).toBeNull();
  });

  it("API-03: análise inexistente mostra a mensagem da API e o caminho de volta", async () => {
    renderizar([new ErroApi(404, "NAO_ENCONTRADA", "Não encontramos o que você procurou.")]);
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Não encontramos o que você procurou.",
    );
    expect(screen.queryByRole("button", { name: /tentar de novo/i })).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: /voltar ao histórico/i })).toHaveAttribute(
      "href",
      "#/historico",
    );
  });

  it("HI-04: banco fora ao abrir mostra a mensagem e 'Tentar de novo' recarrega", async () => {
    const { api } = renderizar([
      new ErroApi(503, "BANCO_INDISPONIVEL", "O armazenamento está fora do ar agora."),
      detalhe(),
    ]);
    await userEvent.click(await screen.findByRole("button", { name: "Tentar de novo" }));
    expect(await screen.findByText("Golpe")).toBeInTheDocument();
    expect(api.obterAnalise).toHaveBeenCalledTimes(2);
  });
});

describe("HI-06: apagar a análise", () => {
  it("HI-06: pede confirmação; ao confirmar, apaga e avisa quem chamou", async () => {
    const usuario = userEvent.setup();
    const { api, aoApagar } = renderizar([detalhe()]);
    await usuario.click(await screen.findByRole("button", { name: "Apagar análise" }));

    expect(api.apagarAnalise).not.toHaveBeenCalled();
    const confirmar = screen.getByRole("button", { name: "Sim, apagar" });
    expect(confirmar).toHaveFocus();
    await usuario.click(confirmar);

    expect(api.apagarAnalise).toHaveBeenCalledWith("a1");
    expect(aoApagar).toHaveBeenCalledTimes(1);
  });

  it("HI-06: cancelar não apaga e devolve o foco ao botão", async () => {
    const usuario = userEvent.setup();
    const { api } = renderizar([detalhe()]);
    await usuario.click(await screen.findByRole("button", { name: "Apagar análise" }));
    await usuario.click(screen.getByRole("button", { name: "Cancelar" }));

    expect(api.apagarAnalise).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "Apagar análise" })).toHaveFocus();
  });

  it("HI-06: se apagar falhar, mostra a mensagem e não sai da tela", async () => {
    const usuario = userEvent.setup();
    const { aoApagar } = renderizar(
      [detalhe()],
      [new ErroApi(503, "BANCO_INDISPONIVEL", "O armazenamento está fora do ar agora.")],
    );
    await usuario.click(await screen.findByRole("button", { name: "Apagar análise" }));
    await usuario.click(screen.getByRole("button", { name: "Sim, apagar" }));

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "O armazenamento está fora do ar agora.",
    );
    expect(aoApagar).not.toHaveBeenCalled();
    expect(screen.getByText("Golpe")).toBeInTheDocument();
  });
});
