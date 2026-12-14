import { act, render } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { CenaAbertura } from "../src/componentes/CenaAbertura";
import { QUADRO_FINAL, calcularCena } from "../src/componentes/cena";

// Janela de 800 px; a cena começa no topo da página e há rolagem de sobra.
const BASE = { topoDaCena: 0, alturaJanela: 800, rolagemMaxima: 2000 };

describe("calcularCena", () => {
  it("I8a: o primeiro quadro é monocromático (sem cor, sem relevo, fio no início)", () => {
    expect(calcularCena({ ...BASE, rolagem: 0 })).toEqual({
      revelar: 0,
      tracado: 490,
      profundidade: 18,
    });
  });

  it("I8a: ao rolar o suficiente, chega ao quadro final com cor e relevo", () => {
    expect(calcularCena({ ...BASE, rolagem: 400 })).toEqual(QUADRO_FINAL);
  });

  it("I8a: a cor aparece aos poucos durante a rolagem", () => {
    const meio = calcularCena({ ...BASE, rolagem: 200 });
    expect(meio.revelar).toBeGreaterThan(0);
    expect(meio.revelar).toBeLessThan(1);
    expect(meio.profundidade).toBeGreaterThan(0);
    expect(meio.profundidade).toBeLessThan(18);
  });

  it("I8a: ao subir, volta aos traços (depende só da posição, nos dois sentidos)", () => {
    const descendo = [0, 100, 200, 300].map(
      (rolagem) => calcularCena({ ...BASE, rolagem }).revelar,
    );
    const subindo = [300, 200, 100, 0].map((rolagem) => calcularCena({ ...BASE, rolagem }).revelar);
    expect(subindo).toEqual([...descendo].reverse());
    expect(descendo).toEqual([...descendo].sort((a, b) => a - b));
  });

  it("I8a: cena mais abaixo só começa a mudar quando entra na tela", () => {
    const abaixo = { ...BASE, topoDaCena: 1200 };
    expect(calcularCena({ ...abaixo, rolagem: 0 }).revelar).toBe(0);
    expect(calcularCena({ ...abaixo, rolagem: 400 }).revelar).toBe(0); // topo ainda no pé da janela
    expect(calcularCena({ ...abaixo, rolagem: 1200 })).toEqual(QUADRO_FINAL);
  });

  it("I8a: no celular, com a cena no fim da página, a transição ainda acontece enquanto ela aparece", () => {
    // 360 × 740: a cena fica abaixo do formulário e a página acaba logo depois dela.
    const celular = { topoDaCena: 1100, alturaJanela: 740, rolagemMaxima: 620 };
    expect(calcularCena({ ...celular, rolagem: 0 }).revelar).toBe(0);
    const entrando = calcularCena({ ...celular, rolagem: 500 });
    expect(entrando.revelar).toBeLessThan(1);
    expect(calcularCena({ ...celular, rolagem: 620 })).toEqual(QUADRO_FINAL);
  });

  it("I8a: se a página não tem rolagem para revelar a cena, mostra o quadro final", () => {
    expect(calcularCena({ ...BASE, rolagem: 0, rolagemMaxima: 0 })).toEqual(QUADRO_FINAL);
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
    expect(cena?.querySelector("svg")).toHaveAttribute("focusable", "false");
    expect(cena?.querySelectorAll("a, button, input, textarea, select, [tabindex]")).toHaveLength(
      0,
    );
  });

  it("I8a: com movimento reduzido, mostra o quadro final parado e não escuta a rolagem", () => {
    simularMovimentoReduzido(true);
    const escutar = vi.spyOn(window, "addEventListener");
    const { container } = render(<CenaAbertura />);
    const cena = container.querySelector<HTMLElement>(".cena");
    expect(cena?.style.getPropertyValue("--revelar")).toBe("1");
    expect(cena?.style.getPropertyValue("--profundidade")).toBe("0px");
    expect(escutar).not.toHaveBeenCalledWith("scroll", expect.anything(), expect.anything());
  });

  it("I8a: acompanha a rolagem da página (nada toca sozinho)", () => {
    simularMovimentoReduzido(false);
    // Como no navegador: o quadro roda depois, não dentro da chamada.
    const fila: FrameRequestCallback[] = [];
    vi.spyOn(window, "requestAnimationFrame").mockImplementation((cb) => fila.push(cb));
    const rolarPara = (y: number) =>
      act(() => {
        vi.stubGlobal("scrollY", y);
        window.dispatchEvent(new Event("scroll"));
        fila.splice(0).forEach((cb) => cb(0));
      });
    vi.spyOn(document.documentElement, "scrollHeight", "get").mockReturnValue(2800);
    vi.stubGlobal("innerHeight", 800);
    vi.stubGlobal("scrollY", 0);

    const { container } = render(<CenaAbertura />);
    const cena = container.querySelector<HTMLElement>(".cena");
    expect(cena?.style.getPropertyValue("--revelar")).toBe("0");

    rolarPara(400);
    expect(cena?.style.getPropertyValue("--revelar")).toBe("1");

    rolarPara(0);
    expect(cena?.style.getPropertyValue("--revelar")).toBe("0");
  });
});
