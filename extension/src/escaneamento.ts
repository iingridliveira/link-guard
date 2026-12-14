import { analyzeLink, type LinkAnalysisResult } from "@link-guard/analyzer";

/** Marca visível no DOM: "dangerous", "suspicious" ou "safe". */
export const ATRIBUTO_MARCA = "data-link-guard-flagged";

function marcar(anchor: HTMLAnchorElement, result: LinkAnalysisResult): void {
  anchor.setAttribute(ATRIBUTO_MARCA, result.verdict);
  if (result.verdict === "safe") {
    // Um link que deixou de ser suspeito (href trocado) perde o destaque.
    anchor.style.removeProperty("outline");
    anchor.style.removeProperty("outline-offset");
    anchor.removeAttribute("title");
    return;
  }
  anchor.style.outline =
    result.verdict === "dangerous" ? "2px solid #d32f2f" : "2px dashed #f9a825";
  anchor.style.outlineOffset = "1px";
  anchor.title = `⚠️ Link Guard: ${result.verdict.toUpperCase()} (score ${result.score})\n${result.reasons.join(
    "\n",
  )}`;
}

/**
 * Cria o escaneamento da página. Cada chamada devolve **todos** os links suspeitos ou perigosos
 * presentes agora, e não só os novos: o popup pede um escaneamento depois do automático e precisa
 * da lista inteira, e a contagem do ícone não pode cair quando a página ganha links novos.
 * O resultado fica guardado por link; só links novos ou com href trocado são analisados de novo.
 */
export function criarEscaneador(analisar: typeof analyzeLink = analyzeLink) {
  const analisados = new WeakMap<
    HTMLAnchorElement,
    { href: string; resultado: LinkAnalysisResult }
  >();

  return function escanear(doc: Document): LinkAnalysisResult[] {
    const anchors = Array.from(doc.querySelectorAll("a[href]")) as HTMLAnchorElement[];
    const suspeitos: LinkAnalysisResult[] = [];

    for (const anchor of anchors) {
      const href = anchor.href;
      if (!href || href.startsWith("javascript:") || href.startsWith("mailto:")) continue;

      let guardado = analisados.get(anchor);
      if (guardado?.href !== href) {
        guardado = { href, resultado: analisar(href, anchor.textContent ?? undefined) };
        analisados.set(anchor, guardado);
        marcar(anchor, guardado.resultado);
      }
      if (guardado.resultado.verdict !== "safe") suspeitos.push(guardado.resultado);
    }

    return suspeitos;
  };
}
