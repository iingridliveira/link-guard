/**
 * Content script: scans the page's anchor tags, flags suspicious/dangerous
 * ones visually, and reports a summary to the background worker for the
 * toolbar badge.
 */

import type { LinkAnalysisResult } from "@link-guard/analyzer";
import { criarEscaneador } from "./escaneamento";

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

runScan();

// Re-scan when the page mutates (SPAs, infinite scroll, etc.), debounced.
let rescanTimer: ReturnType<typeof setTimeout> | undefined;
const observer = new MutationObserver(() => {
  clearTimeout(rescanTimer);
  rescanTimer = setTimeout(runScan, 500);
});
observer.observe(document.documentElement, { childList: true, subtree: true });

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (message?.type === "LINK_GUARD_REQUEST_SCAN") {
    const flagged = escanear(document);
    sendResponse({ count: flagged.length, results: flagged });
  }
  return true;
});
