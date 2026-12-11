/**
 * Content script: scans the page's anchor tags, flags suspicious/dangerous
 * ones visually, and reports a summary to the background worker for the
 * toolbar badge.
 */

import { analyzeLink, type LinkAnalysisResult } from "@link-guard/analyzer";

const FLAG_ATTRIBUTE = "data-link-guard-flagged";

function styleFlaggedLink(anchor: HTMLAnchorElement, result: LinkAnalysisResult): void {
  anchor.setAttribute(FLAG_ATTRIBUTE, result.verdict);
  anchor.style.outline =
    result.verdict === "dangerous" ? "2px solid #d32f2f" : "2px dashed #f9a825";
  anchor.style.outlineOffset = "1px";
  anchor.title = `⚠️ Link Guard: ${result.verdict.toUpperCase()} (score ${result.score})\n${result.reasons.join(
    "\n",
  )}`;
}

export function scanDocument(doc: Document): LinkAnalysisResult[] {
  const anchors = Array.from(doc.querySelectorAll("a[href]")) as HTMLAnchorElement[];
  const flagged: LinkAnalysisResult[] = [];

  for (const anchor of anchors) {
    if (anchor.getAttribute(FLAG_ATTRIBUTE)) continue;

    const href = anchor.href;
    if (!href || href.startsWith("javascript:") || href.startsWith("mailto:")) continue;

    const result = analyzeLink(href, anchor.textContent ?? undefined);
    if (result.verdict !== "safe") {
      styleFlaggedLink(anchor, result);
      flagged.push(result);
    } else {
      anchor.setAttribute(FLAG_ATTRIBUTE, "safe");
    }
  }

  return flagged;
}

function reportToBackground(flagged: LinkAnalysisResult[]): void {
  chrome.runtime.sendMessage({
    type: "LINK_GUARD_SCAN_RESULT",
    count: flagged.length,
    results: flagged,
  });
}

function runScan(): void {
  const flagged = scanDocument(document);
  reportToBackground(flagged);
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
    const flagged = scanDocument(document);
    sendResponse({ count: flagged.length, results: flagged });
  }
  return true;
});
