import { analyzeLink, type LinkAnalysisResult } from "@link-guard/analyzer";

/**
 * Única marca que o Link Guard põe na página: "dangerous" ou "suspicious", só em links suspeitos.
 * O destaque visual vem do content.css da extensão, por este atributo. O title e os estilos inline
 * da página nunca são tocados, então tirar a marca devolve o link exatamente como a página o fez.
 */
export const ATRIBUTO_MARCA = "data-link-guard-flagged";

function marcar(anchor: HTMLAnchorElement, result: LinkAnalysisResult): void {
  if (result.verdict === "safe") {
    anchor.removeAttribute(ATRIBUTO_MARCA);
  } else if (anchor.getAttribute(ATRIBUTO_MARCA) !== result.verdict) {
    anchor.setAttribute(ATRIBUTO_MARCA, result.verdict);
  }
}

function destinoElegivel(anchor: HTMLAnchorElement): boolean {
  const href = anchor.hasAttribute("href") ? anchor.href : "";
  return Boolean(href) && !href.startsWith("javascript:") && !href.startsWith("mailto:");
}

type Analisado = { href: string; texto: string | undefined; resultado: LinkAnalysisResult };

/**
 * Cria o escaneamento da página. Cada chamada devolve **todos** os links suspeitos ou perigosos
 * presentes agora, e não só os novos: o popup pede um escaneamento depois do automático e precisa
 * da lista inteira, e a contagem do ícone não pode cair quando a página ganha links novos.
 * O resultado fica guardado por link e só é refeito quando o href ou o texto mudam (o analisador
 * usa os dois: o texto pode exibir um domínio e o link apontar para outro).
 */
export function criarEscaneador(analisar: typeof analyzeLink = analyzeLink) {
  const analisados = new WeakMap<HTMLAnchorElement, Analisado>();

  return function escanear(doc: Document): LinkAnalysisResult[] {
    // Inclui links já marcados que perderam o href, para tirar a marca deles.
    const anchors = Array.from(
      doc.querySelectorAll(`a[href], a[${ATRIBUTO_MARCA}]`),
    ) as HTMLAnchorElement[];
    const suspeitos: LinkAnalysisResult[] = [];

    for (const anchor of anchors) {
      const href = anchor.href;
      if (!destinoElegivel(anchor)) {
        // O destino deixou de ser um link (sem href, mailto:, javascript:): sai só a marca.
        anchor.removeAttribute(ATRIBUTO_MARCA);
        analisados.delete(anchor);
        continue;
      }
      const texto = anchor.textContent ?? undefined;

      let guardado = analisados.get(anchor);
      if (guardado?.href !== href || guardado.texto !== texto) {
        guardado = { href, texto, resultado: analisar(href, texto) };
        analisados.set(anchor, guardado);
      }
      // Sempre confere a marca: se algo a tirou ou trocou, volta ao veredito guardado.
      marcar(anchor, guardado.resultado);
      if (guardado.resultado.verdict !== "safe") suspeitos.push(guardado.resultado);
    }

    return suspeitos;
  };
}

/**
 * Observa a página e chama `aoMudar` (com espera, para juntar rajadas) quando links entram ou saem,
 * quando um href muda ou quando o texto de um link muda. Assim o destaque e o badge acompanham a
 * página sem depender de abrir o popup. A marca do próprio Link Guard (ATRIBUTO_MARCA) não é
 * observada, então marcar um link não dispara outro escaneamento.
 */
export function observarMudancas(
  raiz: Node,
  aoMudar: () => void,
  esperaMs = 500,
): MutationObserver {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const observador = new MutationObserver(() => {
    clearTimeout(timer);
    timer = setTimeout(aoMudar, esperaMs);
  });
  observador.observe(raiz, {
    childList: true,
    subtree: true,
    characterData: true,
    attributes: true,
    attributeFilter: ["href"],
  });
  return observador;
}
