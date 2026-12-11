import type { LinkAnalysisResult } from "@link-guard/analyzer";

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
    item.textContent = `[${result.verdict.toUpperCase()}] ${result.url} — ${result.reasons.join("; ")}`;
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
