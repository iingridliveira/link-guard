/**
 * Background service worker: keeps the toolbar badge in sync with the
 * number of suspicious/dangerous links found on the active tab.
 */

chrome.runtime.onMessage.addListener((message, sender) => {
  if (message?.type === "LINK_GUARD_SCAN_RESULT" && sender.tab?.id !== undefined) {
    const count: number = message.count ?? 0;
    chrome.action.setBadgeText({
      tabId: sender.tab.id,
      text: count > 0 ? String(count) : "",
    });
    chrome.action.setBadgeBackgroundColor({
      tabId: sender.tab.id,
      color: count > 0 ? "#d32f2f" : "#00000000",
    });
  }
});
