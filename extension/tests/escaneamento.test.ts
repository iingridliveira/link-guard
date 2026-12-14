import { analyzeLink } from "@link-guard/analyzer";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ATRIBUTO_MARCA, criarEscaneador } from "../src/escaneamento";

// Links fictícios: domínios .example são reservados e não existem.
const GOLPE = "https://itau-seguro-pix.example/regularize";
const OUTRO_GOLPE = "https://nubank-desbloqueio.example/conta";
const SEGURO = "https://www.itau.com.br/";

function pagina(...hrefs: string[]) {
  document.body.innerHTML = hrefs.map((h) => `<a href="${h}">${h}</a>`).join("");
}

const urls = (resultados: { url: string }[]) => resultados.map((r) => r.url);

describe("escaneamento da página (content script)", () => {
  beforeEach(() => {
    document.body.innerHTML = "";
  });

  it("I6: o escaneamento pedido pelo popup ainda devolve os links marcados no primeiro", () => {
    pagina(GOLPE, SEGURO);
    const escanear = criarEscaneador();

    expect(urls(escanear(document))).toEqual([GOLPE]); // escaneamento ao carregar
    expect(urls(escanear(document))).toEqual([GOLPE]); // popup aberto depois: antes vinha []
  });

  it("I6: links novos (SPA, rolagem infinita) entram sem tirar os antigos da contagem", () => {
    pagina(GOLPE);
    const escanear = criarEscaneador();
    escanear(document);

    document.body.insertAdjacentHTML("beforeend", `<a href="${OUTRO_GOLPE}">oferta</a>`);
    expect(urls(escanear(document))).toEqual([GOLPE, OUTRO_GOLPE]);
  });

  it("I6: não devolve links seguros e marca os suspeitos na página", () => {
    pagina(GOLPE, SEGURO);
    criarEscaneador()(document);
    const [golpe, seguro] = Array.from(document.querySelectorAll("a"));

    expect(golpe?.getAttribute(ATRIBUTO_MARCA)).toBe("dangerous");
    expect(golpe?.style.outline).not.toBe("");
    expect(seguro?.getAttribute(ATRIBUTO_MARCA)).toBe("safe");
    expect(seguro?.style.outline).toBe("");
  });

  it("I6: não reanalisa um link que não mudou", () => {
    pagina(GOLPE, SEGURO);
    const analisar = vi.fn(analyzeLink);
    const escanear = criarEscaneador(analisar);
    escanear(document);
    escanear(document);
    expect(analisar).toHaveBeenCalledTimes(2); // uma vez por link
  });

  it("I6: reanalisa quando o href de um link muda", () => {
    pagina(SEGURO);
    const escanear = criarEscaneador();
    expect(escanear(document)).toEqual([]);

    document.querySelector("a")?.setAttribute("href", GOLPE);
    expect(urls(escanear(document))).toEqual([GOLPE]);

    document.querySelector("a")?.setAttribute("href", SEGURO);
    expect(escanear(document)).toEqual([]);
    const link = document.querySelector("a");
    expect(link?.getAttribute(ATRIBUTO_MARCA)).toBe("safe");
    expect(link?.style.outline).toBe("");
  });

  it("ignora javascript: e mailto:", () => {
    pagina("javascript:void(0)", "mailto:alguem@example.com");
    expect(criarEscaneador()(document)).toEqual([]);
  });
});
