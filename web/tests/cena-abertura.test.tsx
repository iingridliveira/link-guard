import { act, render } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { CenaAbertura } from "../src/componentes/CenaAbertura";
import { FAIXA_MINIMA, QUADRO_FINAL, TRACADO_INICIAL, calcularCena } from "../src/componentes/cena";

const INICIAL = { tracado: TRACADO_INICIAL, cor: 0, relevo: 0 };

// Desktop 1280 × 800: o chão (faixa de baixo da abertura) começa no pé da janela; a página rola 520 px.
const DESKTOP = { topoDoChao: 800, alturaDoChao: 520, alturaJanela: 800, rolagemMaxima: 520 };
// Celular 360 × 740: o chão fica abaixo do formulário.
const CELULAR = { topoDoChao: 1100, alturaDoChao: 480, alturaJanela: 740, rolagemMaxima: 840 };

describe("calcularCena", () => {
  it("I8a: o primeiro quadro tem só parte dos traços, sem cor e sem relevo", () => {
    expect(calcularCena({ ...DESKTOP, rolagem: 0 })).toEqual(INICIAL);
  });

  it("I8a: três momentos, um de cada vez: traços → cor → relevo", () => {
    const tracos = calcularCena({ ...DESKTOP, rolagem: 88 });
    expect(tracos.tracado).toBeGreaterThan(0);
    expect(tracos.tracado).toBeLessThan(TRACADO_INICIAL);
    expect(tracos).toMatchObject({ cor: 0, relevo: 0 });

    const cor = calcularCena({ ...DESKTOP, rolagem: 260 });
    expect(cor.tracado).toBe(0);
    expect(cor.cor).toBeGreaterThan(0);
    expect(cor.cor).toBeLessThan(1);
    expect(cor.relevo).toBe(0);

    const relevo = calcularCena({ ...DESKTOP, rolagem: 432 });
    expect(relevo).toMatchObject({ tracado: 0, cor: 1 });
    expect(relevo.relevo).toBeGreaterThan(0);
    expect(relevo.relevo).toBeLessThan(1);

    expect(calcularCena({ ...DESKTOP, rolagem: 520 })).toEqual(QUADRO_FINAL);
  });

  it("I8a: a sequência se espalha por mais de 400 px de rolagem (antes passava em ~240 px)", () => {
    expect(calcularCena({ ...DESKTOP, rolagem: 400 })).not.toEqual(QUADRO_FINAL);
    expect(calcularCena({ ...CELULAR, rolagem: 360 + 400 })).not.toEqual(QUADRO_FINAL);
  });

  it("I8a: ao subir, a sequência volta na ordem inversa (depende só da posição)", () => {
    const pontos = [0, 100, 200, 300, 400, 520];
    const descendo = pontos.map((rolagem) => calcularCena({ ...DESKTOP, rolagem }));
    const subindo = [...pontos].reverse().map((rolagem) => calcularCena({ ...DESKTOP, rolagem }));
    expect(subindo).toEqual([...descendo].reverse());
    const cores = descendo.map((q) => q.cor);
    expect(cores).toEqual([...cores].sort((a, b) => a - b));
  });

  it("I8a: no celular, a sequência acontece enquanto o chão aparece abaixo do formulário", () => {
    expect(calcularCena({ ...CELULAR, rolagem: 0 })).toEqual(INICIAL);
    expect(calcularCena({ ...CELULAR, rolagem: 360 })).toEqual(INICIAL); // chão chegando ao pé da tela
    expect(calcularCena({ ...CELULAR, rolagem: 840 })).toEqual(QUADRO_FINAL);
  });

  it("I8a: sem rolagem suficiente para a sequência, mostra o quadro final estático", () => {
    expect(calcularCena({ ...DESKTOP, rolagem: 0, rolagemMaxima: 0 })).toEqual(QUADRO_FINAL);
    expect(calcularCena({ ...DESKTOP, rolagem: 0, rolagemMaxima: FAIXA_MINIMA - 1 })).toEqual(
      QUADRO_FINAL,
    );
  });
});

function simularMovimentoReduzido(reduzido: boolean) {
  vi.stubGlobal(
    "matchMedia",
    vi.fn((consulta: string) => ({
      matches: reduzido && consulta.includes("prefers-reduced-motion"),
      media: consulta,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    })),
  );
}

/** Simula a página: o chão fica 800 px abaixo do topo e tem 520 px de altura (como no desktop). */
function simularPagina(alturaDocumento: number) {
  vi.stubGlobal("innerHeight", 800);
  vi.stubGlobal("scrollY", 0);
  vi.spyOn(document.documentElement, "scrollHeight", "get").mockImplementation(() => pagina.altura);
  const pagina = { altura: alturaDocumento };
  vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (this: Element) {
    const topo = this.classList.contains("cena__chao") ? 800 - window.scrollY : 0;
    const altura = this.classList.contains("cena__chao") ? 520 : 0;
    return { top: topo, height: altura } as DOMRect;
  });
  // Como no navegador: o quadro roda depois, não dentro da chamada.
  const fila: FrameRequestCallback[] = [];
  vi.spyOn(window, "requestAnimationFrame").mockImplementation((cb) => fila.push(cb));
  const rodarQuadros = () => fila.splice(0).forEach((cb) => cb(0));
  return { pagina, rodarQuadros };
}

const variavel = (el: HTMLElement | null, nome: string) => el?.style.getPropertyValue(nome);

describe("CenaAbertura", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("I8a: é decorativa: escondida de leitores de tela e sem nada que receba foco", () => {
    simularMovimentoReduzido(false);
    const { container } = render(<CenaAbertura />);
    const cena = container.querySelector(".cena");
    expect(cena).toHaveAttribute("aria-hidden", "true");
    const svgs = cena?.querySelectorAll("svg") ?? [];
    expect(svgs.length).toBeGreaterThan(0);
    svgs.forEach((svg) => expect(svg).toHaveAttribute("focusable", "false"));
    expect(cena?.querySelectorAll("a, button, input, textarea, select, [tabindex]")).toHaveLength(
      0,
    );
  });

  it("I8a: com movimento reduzido, mostra o quadro final parado e não escuta a rolagem", () => {
    simularMovimentoReduzido(true);
    const escutar = vi.spyOn(window, "addEventListener");
    const { container } = render(<CenaAbertura />);
    const cena = container.querySelector<HTMLElement>(".cena");
    expect(variavel(cena, "--tracado")).toBe("0");
    expect(variavel(cena, "--cor")).toBe("1");
    expect(variavel(cena, "--relevo")).toBe("1");
    expect(escutar).not.toHaveBeenCalledWith("scroll", expect.anything(), expect.anything());
  });

  it("I8a: acompanha a rolagem nos dois sentidos (nada toca sozinho)", () => {
    simularMovimentoReduzido(false);
    const { rodarQuadros } = simularPagina(1320);
    const rolarPara = (y: number) =>
      act(() => {
        vi.stubGlobal("scrollY", y);
        window.dispatchEvent(new Event("scroll"));
        rodarQuadros();
      });

    const { container } = render(<CenaAbertura />);
    const cena = container.querySelector<HTMLElement>(".cena");
    expect(variavel(cena, "--tracado")).toBe(String(TRACADO_INICIAL));
    expect(variavel(cena, "--cor")).toBe("0");

    rolarPara(520);
    expect(variavel(cena, "--cor")).toBe("1");
    expect(variavel(cena, "--relevo")).toBe("1");

    rolarPara(0);
    expect(variavel(cena, "--cor")).toBe("0");
    expect(variavel(cena, "--relevo")).toBe("0");
  });

  it("I8a: recalcula quando a página muda de tamanho (ex.: o resultado aparece), sem rolar", () => {
    simularMovimentoReduzido(false);
    const { pagina, rodarQuadros } = simularPagina(800); // ainda sem rolagem: quadro final
    let avisarMudanca: () => void = () => undefined;
    vi.stubGlobal(
      "ResizeObserver",
      class {
        constructor(cb: () => void) {
          avisarMudanca = cb;
        }
        observe() {}
        disconnect() {}
      },
    );

    const { container } = render(<CenaAbertura />);
    const cena = container.querySelector<HTMLElement>(".cena");
    expect(variavel(cena, "--cor")).toBe("1");

    act(() => {
      pagina.altura = 1320; // o resultado da análise cresceu a página
      avisarMudanca();
      rodarQuadros();
    });
    expect(variavel(cena, "--cor")).toBe("0");
  });
});
