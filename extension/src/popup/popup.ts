import type { LinkAnalysisResult } from "@link-guard/analyzer";
import { criarClienteViaServiceWorker } from "../mensagens-ia";
import { montarAnaliseIa } from "./analise-ia";

// ADR-0003: o popup não faz fetch; pede a análise ao service worker.
const cliente = criarClienteViaServiceWorker((pedido) => chrome.runtime.sendMessage(pedido));

const ROTULO_LOCAL: Record<string, string> = { dangerous: "Perigoso", suspicious: "Suspeito" };

function render(results: LinkAnalysisResult[]): void {
  const summary = document.getElementById("summary")!;
  const list = document.getElementById("results")!;

  if (results.length === 0) {
    summary.textContent = "Nenhum link suspeito encontrado nesta página.";
    return;
  }

  summary.textContent = `${results.length} link(s) suspeito(s)/perigoso(s) encontrado(s).`;

  for (const result of results) {
    const item = document.createElement("li");
    item.className = result.verdict;

    const titulo = document.createElement("p");
    titulo.className = "link__titulo";
    titulo.textContent = `${ROTULO_LOCAL[result.verdict] ?? result.verdict}: ${result.url}`;

    const motivos = document.createElement("p");
    motivos.className = "link__motivos";
    motivos.textContent = result.reasons.join("; ");

    item.append(titulo, motivos);
    // Só links suspicious/dangerous chegam aqui (o content script não envia os safe).
    montarAnaliseIa(item, result.url, cliente);
    list.appendChild(item);
  }
}

chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
  const tabId = tabs[0]?.id;
  if (tabId === undefined) return;

  chrome.tabs.sendMessage(
    tabId,
    { type: "LINK_GUARD_REQUEST_SCAN" },
    (response: { count: number; results: LinkAnalysisResult[] } | undefined) => {
      if (chrome.runtime.lastError || !response) {
        document.getElementById("summary")!.textContent = "Não foi possível escanear esta página.";
        return;
      }
      render(response.results);
    },
  );
});
