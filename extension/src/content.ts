/**
 * Content script: scans the page's anchor tags, flags suspicious/dangerous
 * ones visually, and reports a summary to the background worker for the
 * toolbar badge.
 */

import type { LinkAnalysisResult } from "@link-guard/analyzer";
import { criarEscaneador, observarMudancas } from "./escaneamento";

// Um único escaneador para a página: o automático e o pedido pelo popup veem a mesma lista.
const escanear = criarEscaneador();

function reportToBackground(flagged: LinkAnalysisResult[]): void {
  chrome.runtime.sendMessage({
    type: "LINK_GUARD_SCAN_RESULT",
    count: flagged.length,
    results: flagged,
  });
}

function runScan(): void {
  reportToBackground(escanear(document));
}

// Registrado antes do primeiro escaneamento: o popup responde mesmo que a varredura inicial falhe.
chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (message?.type === "LINK_GUARD_REQUEST_SCAN") {
    const flagged = escanear(document);
    sendResponse({ count: flagged.length, results: flagged });
  }
  return true;
});

// Reescaneia quando links entram ou saem, quando um href ou o texto de um link muda (SPAs,
// rolagem infinita): o destaque e o badge acompanham a página sem abrir o popup.
observarMudancas(document.documentElement, runScan);

runScan();
