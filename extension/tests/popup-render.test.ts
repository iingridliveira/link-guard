import type { LinkAnalysisResult } from "@link-guard/analyzer";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderizar, textoResumo } from "../src/popup/render";

function resultado(parcial: Partial<LinkAnalysisResult>): LinkAnalysisResult {
  return {
    url: "https://correios-rastreio-seguro.example/regularizar",
    verdict: "dangerous",
    score: 65,
    reasons: ["Marca fora do domínio oficial"],
    ...parcial,
  } as LinkAnalysisResult;
}

describe("popup: lista de links", () => {
  let summary: HTMLElement;
  let list: HTMLElement;

  beforeEach(() => {
    document.body.innerHTML = '<div id="summary"></div><ul id="results"></ul>';
    summary = document.getElementById("summary")!;
    list = document.getElementById("results")!;
  });

  it("o resumo conta suspeitos e perigosos, no singular e no plural", () => {
    expect(textoResumo(0)).toBe("Nenhum link suspeito encontrado nesta página.");
    expect(textoResumo(1)).toBe("1 link suspeito ou perigoso nesta página");
    expect(textoResumo(3)).toBe("3 links suspeitos ou perigosos nesta página");
  });

  it("mostra o selo, o endereço, os motivos e chama o botão de IA para cada link", () => {
    const montarIa = vi.fn();
    renderizar(
      [resultado({}), resultado({ url: "http://192.0.2.10/login", verdict: "suspicious" })],
      summary,
      list,
      montarIa,
    );

    expect(summary.textContent).toBe("2 links suspeitos ou perigosos nesta página");
    const itens = list.querySelectorAll("li");
    expect(Array.from(itens).map((i) => i.className)).toEqual(["dangerous", "suspicious"]);
    expect(Array.from(itens).map((i) => i.querySelector(".link__selo")!.textContent)).toEqual([
      "Perigoso",
      "Suspeito",
    ]);
    expect(itens[1]!.querySelector(".link__titulo")!.textContent).toBe("http://192.0.2.10/login");
    expect(montarIa).toHaveBeenCalledTimes(2);
    expect(montarIa).toHaveBeenLastCalledWith(itens[1], "http://192.0.2.10/login");
  });

  it("API-09: HTML vindo da página aparece como texto, sem criar elementos", () => {
    const malicioso = 'https://x.example/"><img src=x onerror="alert(1)">';
    renderizar(
      [resultado({ url: malicioso, reasons: ["<b>motivo</b>"], verdict: "<i>x</i>" as never })],
      summary,
      list,
      () => {},
    );

    expect(list.querySelector("img, b, i")).toBeNull();
    expect(list.querySelector(".link__titulo")!.textContent).toBe(malicioso);
    expect(list.querySelector(".link__motivos")!.textContent).toBe("<b>motivo</b>");
    expect(list.querySelector(".link__selo")!.textContent).toBe("<i>x</i>");
  });
});
