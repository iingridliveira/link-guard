import { analyzeLink, type LinkAnalysisResult } from "@link-guard/analyzer";

/**
 * Única marca que o Link Guard põe na página: "dangerous" ou "suspicious", só em links suspeitos.
 * O destaque visual vem do content.css da extensão, por este atributo. O title e os estilos inline
 * da página nunca são tocados, então tirar a marca devolve o link exatamente como a página o fez.
 */
export const ATRIBUTO_MARCA = "data-link-guard-flagged";

function marcar(anchor: Element, result: LinkAnalysisResult): void {
  if (result.verdict === "safe") {
    anchor.removeAttribute(ATRIBUTO_MARCA);
  } else if (anchor.getAttribute(ATRIBUTO_MARCA) !== result.verdict) {
    anchor.setAttribute(ATRIBUTO_MARCA, result.verdict);
  }
}

/**
 * Destino http(s) do link, sempre como texto, ou null se não houver o que analisar.
 * Lê o atributo em vez de `anchor.href`: num `<a>` de SVG essa propriedade é um objeto
 * (SVGAnimatedString), e tratá-la como texto interrompia a varredura da página inteira.
 */
function destinoDo(anchor: Element): string | null {
  const bruto = anchor.getAttribute("href")?.trim();
  if (!bruto) return null;
  try {
    const url = new URL(bruto, anchor.baseURI);
    return url.protocol === "http:" || url.protocol === "https:" ? url.href : null;
  } catch {
    // Endereço http(s) malformado também é sinal: segue para o analyzer como a página o escreveu.
    return /^https?:/i.test(bruto) ? bruto : null;
  }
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
  const analisados = new WeakMap<Element, Analisado>();

  return function escanear(doc: Document): LinkAnalysisResult[] {
    // Inclui links já marcados que perderam o href, para tirar a marca deles.
    const anchors = Array.from(doc.querySelectorAll(`a[href], a[${ATRIBUTO_MARCA}]`));
    const suspeitos: LinkAnalysisResult[] = [];

    for (const anchor of anchors) {
      const href = destinoDo(anchor);
      if (href === null) {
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
 * Observa a página e chama `aoMudar` (no máximo uma vez a cada `esperaMs`, para juntar rajadas) quando links entram ou saem,
 * quando um href muda ou quando o texto de um link muda. Assim o destaque e o badge acompanham a
 * página sem depender de abrir o popup. A marca do próprio Link Guard (ATRIBUTO_MARCA) não é
 * observada, então marcar um link não dispara outro escaneamento.
 * A espera não recomeça a cada mudança: numa página que nunca para de mudar (chat, cotação, placar),
 * recomeçar adiaria o escaneamento para sempre.
 */
export function observarMudancas(
  raiz: Node,
  aoMudar: () => void,
  esperaMs = 500,
): MutationObserver {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const observador = new MutationObserver(() => {
    if (timer !== undefined) return;
    timer = setTimeout(() => {
      timer = undefined;
      aoMudar();
    }, esperaMs);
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
