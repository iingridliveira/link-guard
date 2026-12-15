import type { LinkAnalysisResult } from "@link-guard/analyzer";
import { criarClienteViaServiceWorker } from "../mensagens-ia";
import { montarAnaliseIa } from "./analise-ia";
import { renderizar } from "./render";

// ADR-0003: o popup não faz fetch; pede a análise ao service worker.
const cliente = criarClienteViaServiceWorker((pedido) => chrome.runtime.sendMessage(pedido));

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
      renderizar(
        response.results,
        document.getElementById("summary")!,
        document.getElementById("results")!,
        (item, url) => montarAnaliseIa(item, url, cliente),
      );
    },
  );
});
