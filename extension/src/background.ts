/**
 * Background service worker:
 * - mantém o badge com o número de links suspeitos/perigosos da aba;
 * - é o único lugar que chama a API do Link Guard (ADR-0003, opção A), a pedido do popup.
 */
import { criarClienteIa, criarObtentorDeClienteId, type ArmazenamentoChaves } from "./api";
import { ehPedidoAnaliseIa, responderPedido } from "./mensagens-ia";

const armazenamento: ArmazenamentoChaves = {
  async get(chave) {
    const itens = await chrome.storage.local.get(chave);
    const valor: unknown = itens[chave];
    return typeof valor === "string" ? valor : undefined;
  },
  async set(chave, valor) {
    await chrome.storage.local.set({ [chave]: valor });
  },
};

const cliente = criarClienteIa(__LINK_GUARD_API_URL__, {
  obterClienteId: criarObtentorDeClienteId(armazenamento),
});

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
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
    return;
  }

  // Só pedidos desta própria extensão, com a URL em texto.
  if (sender.id === chrome.runtime.id && ehPedidoAnaliseIa(message)) {
    void responderPedido(message, cliente).then(sendResponse);
    return true; // resposta assíncrona
  }
});
