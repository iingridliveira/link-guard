import { analyzeLink } from "@link-guard/analyzer";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ATRIBUTO_MARCA, criarEscaneador, observarMudancas } from "../src/escaneamento";

// Links fictícios: domínios .example são reservados e não existem.
const GOLPE = "https://itau-seguro-pix.example/regularize";
const OUTRO_GOLPE = "https://nubank-desbloqueio.example/conta";
const SEGURO = "https://www.itau.com.br/";
// Mesmo href: seguro com texto neutro, suspeito quando o texto mostra outro domínio.
const HREF_NEUTRO = "https://cadastro-atualizado.example/entrar";

function pagina(...hrefs: string[]) {
  document.body.innerHTML = hrefs.map((h) => `<a href="${h}">${h}</a>`).join("");
}

const urls = (resultados: { url: string }[]) => resultados.map((r) => r.url);
const links = () => Array.from(document.querySelectorAll("a"));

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

  it("I6: marca só os suspeitos, pelo atributo; links seguros ficam sem nenhuma marca", () => {
    pagina(GOLPE, SEGURO);
    criarEscaneador()(document);
    const [golpe, seguro] = links();

    expect(golpe?.getAttribute(ATRIBUTO_MARCA)).toBe("dangerous");
    expect(seguro?.hasAttribute(ATRIBUTO_MARCA)).toBe(false);
  });

  it("I6: link seguro com title e contorno próprios continua igual depois do escaneamento", () => {
    document.body.innerHTML = `<a href="${SEGURO}" title="Meu perfil" style="outline: 1px solid blue; outline-offset: 3px">Perfil</a>`;
    const antes = document.body.innerHTML;
    criarEscaneador()(document);

    const [link] = links();
    expect(link?.getAttribute("title")).toBe("Meu perfil");
    expect(link?.style.outline).toBe("1px solid blue");
    expect(link?.style.outlineOffset).toBe("3px");
    expect(document.body.innerHTML).toBe(antes);
  });

  it("I6: o destaque não sobrescreve o title nem o estilo inline do link suspeito", () => {
    document.body.innerHTML = `<a href="${GOLPE}" title="Promoção" style="outline: 1px solid blue">Pix</a>`;
    criarEscaneador()(document);

    const [link] = links();
    expect(link?.getAttribute(ATRIBUTO_MARCA)).toBe("dangerous");
    expect(link?.getAttribute("title")).toBe("Promoção");
    expect(link?.getAttribute("style")).toBe("outline: 1px solid blue"); // intacto, como a página escreveu
  });

  it("I6: suspeito que vira seguro perde só a marca do Link Guard, com title e contorno originais", () => {
    document.body.innerHTML = `<a href="${GOLPE}" title="Meu perfil" style="outline: 1px solid blue">Perfil</a>`;
    const escanear = criarEscaneador();
    expect(urls(escanear(document))).toEqual([GOLPE]);

    const [link] = links();
    link?.setAttribute("href", SEGURO);
    expect(escanear(document)).toEqual([]);
    expect(link?.hasAttribute(ATRIBUTO_MARCA)).toBe(false);
    expect(link?.getAttribute("title")).toBe("Meu perfil");
    expect(link?.getAttribute("style")).toBe("outline: 1px solid blue"); // intacto, como a página escreveu
  });

  it("I6: reanalisa quando só o texto do link muda (o analisador compara texto e destino)", () => {
    document.body.innerHTML = `<a href="${HREF_NEUTRO}">Entrar na conta</a>`;
    const escanear = criarEscaneador();
    expect(escanear(document)).toEqual([]);

    const [link] = links();
    if (link) link.textContent = "https://www.itau.com.br";
    expect(urls(escanear(document))).toEqual([HREF_NEUTRO]);
    expect(link?.getAttribute(ATRIBUTO_MARCA)).toBe("suspicious");

    if (link) link.textContent = "Entrar na conta";
    expect(escanear(document)).toEqual([]);
    expect(link?.hasAttribute(ATRIBUTO_MARCA)).toBe(false);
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

    links()[0]?.setAttribute("href", GOLPE);
    expect(urls(escanear(document))).toEqual([GOLPE]);

    links()[0]?.setAttribute("href", SEGURO);
    expect(escanear(document)).toEqual([]);
    expect(links()[0]?.hasAttribute(ATRIBUTO_MARCA)).toBe(false);
  });

  it.each([
    ["perde o href", (a: HTMLAnchorElement) => a.removeAttribute("href")],
    [
      "passa a mailto:",
      (a: HTMLAnchorElement) => a.setAttribute("href", "mailto:alguem@example.com"),
    ],
    ["passa a javascript:", (a: HTMLAnchorElement) => a.setAttribute("href", "javascript:void(0)")],
  ])("I6: link marcado que %s sai da lista e perde só a marca do Link Guard", (_nome, mudar) => {
    document.body.innerHTML = `<a href="${GOLPE}" title="Promoção" style="outline: 1px solid blue">Pix</a>`;
    const escanear = criarEscaneador();
    expect(urls(escanear(document))).toEqual([GOLPE]);

    const [link] = links();
    if (link) mudar(link);
    expect(escanear(document)).toEqual([]);
    expect(link?.hasAttribute(ATRIBUTO_MARCA)).toBe(false);
    expect(link?.getAttribute("title")).toBe("Promoção");
    expect(link?.getAttribute("style")).toBe("outline: 1px solid blue");
  });

  it("I6: link marcado que volta a ser elegível é marcado de novo", () => {
    pagina(GOLPE);
    const escanear = criarEscaneador();
    escanear(document);
    const [link] = links();
    link?.removeAttribute("href");
    escanear(document);

    link?.setAttribute("href", GOLPE);
    expect(urls(escanear(document))).toEqual([GOLPE]);
    expect(link?.getAttribute(ATRIBUTO_MARCA)).toBe("dangerous");
  });

  it("I6: link removido da página não entra mais na lista", () => {
    pagina(GOLPE, OUTRO_GOLPE);
    const escanear = criarEscaneador();
    expect(urls(escanear(document))).toEqual([GOLPE, OUTRO_GOLPE]);

    links()[0]?.remove();
    expect(urls(escanear(document))).toEqual([OUTRO_GOLPE]);
  });

  it("I6: link dentro de SVG é analisado e não interrompe a varredura dos outros", () => {
    document.body.innerHTML = `<svg><a href="${GOLPE}"><text>Pix</text></a></svg><a href="${OUTRO_GOLPE}">x</a>`;
    const analisar = vi.fn(analyzeLink);
    expect(urls(criarEscaneador(analisar)(document))).toEqual([GOLPE, OUTRO_GOLPE]);
    expect(analisar.mock.calls.map(([href]) => typeof href)).toEqual(["string", "string"]);
  });

  it("I6: href relativo é resolvido pela página e endereço malformado não derruba a varredura", () => {
    document.body.innerHTML = `<a href="/conta">a</a><a href="http://[">b</a><a href="tel:190">c</a><a href="${GOLPE}">d</a>`;
    const analisar = vi.fn(analyzeLink);
    expect(urls(criarEscaneador(analisar)(document))).toContain(GOLPE);
    expect(analisar.mock.calls.map(([href]) => href)).toEqual([
      new URL("/conta", document.baseURI).href,
      "http://[",
      GOLPE,
    ]);
  });

  it("I6: ignora javascript: e mailto:", () => {
    pagina("javascript:void(0)", "mailto:alguem@example.com");
    expect(criarEscaneador()(document)).toEqual([]);
  });
});

describe("observação da página (atualiza destaque e badge sem abrir o popup)", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    document.body.innerHTML = `<a href="${HREF_NEUTRO}">Entrar na conta</a>`;
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  /** Deixa o MutationObserver entregar os registros e corre a espera do debounce. */
  async function assentar() {
    await Promise.resolve();
    vi.advanceTimersByTime(600);
  }

  it.each([
    ["href", (a: HTMLAnchorElement) => a.setAttribute("href", GOLPE)],
    ["texto", (a: HTMLAnchorElement) => (a.textContent = "https://www.itau.com.br")],
    [
      "nó de texto",
      (a: HTMLAnchorElement) => {
        if (a.firstChild) a.firstChild.nodeValue = "https://www.itau.com.br";
      },
    ],
    ["href removido", (a: HTMLAnchorElement) => a.removeAttribute("href")],
    ["link novo", () => document.body.insertAdjacentHTML("beforeend", `<a href="${GOLPE}">x</a>`)],
  ])("I6: mudança de %s reescaneia a página", async (_nome, mudar) => {
    const aoMudar = vi.fn();
    const observador = observarMudancas(document.documentElement, aoMudar);
    const [link] = links();
    if (link) mudar(link);
    await assentar();
    expect(aoMudar).toHaveBeenCalledTimes(1);
    observador.disconnect();
  });

  it("I6: página que nunca para de mudar é reescaneada durante a sequência, não só no fim", async () => {
    const aoMudar = vi.fn();
    const observador = observarMudancas(document.documentElement, aoMudar, 100);
    const [link] = links();
    for (let i = 0; i < 16; i++) {
      if (link) link.textContent = String(i);
      await Promise.resolve();
      vi.advanceTimersByTime(30);
    }
    expect(aoMudar.mock.calls.length).toBeGreaterThanOrEqual(3);
    expect(aoMudar.mock.calls.length).toBeLessThanOrEqual(5);
    observador.disconnect();
  });

  it("I6: a marca que o próprio Link Guard põe não dispara outro escaneamento (sem laço)", async () => {
    const escanear = criarEscaneador();
    const aoMudar = vi.fn(() => escanear(document));
    const observador = observarMudancas(document.documentElement, aoMudar);

    links()[0]?.setAttribute("href", GOLPE);
    await assentar();
    expect(aoMudar).toHaveBeenCalledTimes(1);
    expect(links()[0]?.getAttribute(ATRIBUTO_MARCA)).toBe("dangerous");

    await assentar(); // a marca aplicada acima não conta como mudança da página
    expect(aoMudar).toHaveBeenCalledTimes(1);
    observador.disconnect();
  });
});

describe("destaque por CSS da extensão", () => {
  const css = readFileSync(resolve(__dirname, "../src/content.css"), "utf8");
  const manifest = JSON.parse(readFileSync(resolve(__dirname, "../manifest.json"), "utf8")) as {
    content_scripts: { css?: string[] }[];
  };

  it("I6: o contorno vem do content.css, pelo atributo de marcação de cada veredito", () => {
    expect(css).toContain(`a[${ATRIBUTO_MARCA}="dangerous"]`);
    expect(css).toContain(`a[${ATRIBUTO_MARCA}="suspicious"]`);
  });

  it("I6: o manifest injeta o content.css junto com o content script", () => {
    expect(manifest.content_scripts[0]?.css).toEqual(["content.css"]);
  });
});
