import type { LinkAnalysisResult } from "@link-guard/analyzer";

const ROTULO_LOCAL: Record<string, string> = { dangerous: "Perigoso", suspicious: "Suspeito" };

/** Resumo do topo: a contagem inclui links suspeitos e perigosos. */
export function textoResumo(quantidade: number): string {
  if (quantidade === 0) return "Nenhum link suspeito encontrado nesta página.";
  return quantidade === 1
    ? "1 link suspeito ou perigoso nesta página"
    : `${quantidade} links suspeitos ou perigosos nesta página`;
}

/**
 * Lista os links sinalizados no popup. API-09: todo texto vindo da página entra por textContent.
 * `montarIa` acrescenta o botão "Analisar com IA" (ADR-0001: com o aviso de envio).
 */
export function renderizar(
  results: LinkAnalysisResult[],
  summary: HTMLElement,
  list: HTMLElement,
  montarIa: (item: HTMLElement, url: string) => void,
): void {
  summary.textContent = textoResumo(results.length);

  for (const result of results) {
    const item = document.createElement("li");
    item.className = result.verdict;

    const selo = document.createElement("span");
    selo.className = "link__selo";
    selo.textContent = ROTULO_LOCAL[result.verdict] ?? result.verdict;

    const titulo = document.createElement("p");
    titulo.className = "link__titulo";
    titulo.textContent = result.url;

    const motivos = document.createElement("p");
    motivos.className = "link__motivos";
    motivos.textContent = result.reasons.join("; ");

    item.append(selo, titulo, motivos);
    // Só links suspicious/dangerous chegam aqui (o content script não envia os safe).
    montarIa(item, result.url);
    list.appendChild(item);
  }
}
