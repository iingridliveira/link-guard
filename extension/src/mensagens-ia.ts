/**
 * Conversa entre o popup e o service worker para o "Analisar com IA" (ADR-0003, opção A):
 * o popup pede por `chrome.runtime.sendMessage` e só o service worker faz `fetch` na API.
 */
import { ErroApi, MENSAGEM_GENERICA, ehAnalise, type Analise, type ClienteIa } from "./api";

export const PEDIDO_ANALISE_IA = "LINK_GUARD_ANALISAR_IA";

export interface PedidoAnaliseIa {
  type: typeof PEDIDO_ANALISE_IA;
  url: string;
}

export type RespostaAnaliseIa =
  | { ok: true; analise: Analise }
  | {
      ok: false;
      erro: { status: number; codigo: string; mensagem: string; retryAfterSegundos: number | null };
    };

export function ehPedidoAnaliseIa(valor: unknown): valor is PedidoAnaliseIa {
  return (
    typeof valor === "object" &&
    valor !== null &&
    "type" in valor &&
    valor.type === PEDIDO_ANALISE_IA &&
    "url" in valor &&
    typeof valor.url === "string"
  );
}

/** Service worker: chama a API e devolve um objeto serializável (ErroApi não atravessa a mensagem). */
export async function responderPedido(
  pedido: PedidoAnaliseIa,
  cliente: ClienteIa,
): Promise<RespostaAnaliseIa> {
  try {
    return { ok: true, analise: await cliente.analisarLink(pedido.url) };
  } catch (err) {
    const e = err instanceof ErroApi ? err : new ErroApi(500, "ERRO_INTERNO", MENSAGEM_GENERICA);
    return {
      ok: false,
      erro: {
        status: e.status,
        codigo: e.codigo,
        mensagem: e.mensagem,
        retryAfterSegundos: e.retryAfterSegundos,
      },
    };
  }
}

function ehRespostaDeErro(valor: unknown): valor is Extract<RespostaAnaliseIa, { ok: false }> {
  if (typeof valor !== "object" || valor === null || !("ok" in valor) || valor.ok !== false) {
    return false;
  }
  if (!("erro" in valor) || typeof valor.erro !== "object" || valor.erro === null) return false;
  const e = valor.erro as Record<string, unknown>;
  return (
    typeof e.status === "number" &&
    typeof e.codigo === "string" &&
    typeof e.mensagem === "string" &&
    (e.retryAfterSegundos === null || typeof e.retryAfterSegundos === "number")
  );
}

/** Popup: mesmo `ClienteIa`, mas pedindo ao service worker em vez de fazer `fetch`. */
export function criarClienteViaServiceWorker(
  enviar: (pedido: PedidoAnaliseIa) => Promise<unknown>,
): ClienteIa {
  return {
    async analisarLink(url) {
      let resposta: unknown;
      try {
        resposta = await enviar({ type: PEDIDO_ANALISE_IA, url });
      } catch {
        throw new ErroApi(500, "ERRO_INTERNO", MENSAGEM_GENERICA);
      }
      if (
        typeof resposta === "object" &&
        resposta !== null &&
        "ok" in resposta &&
        resposta.ok === true &&
        "analise" in resposta &&
        ehAnalise(resposta.analise)
      ) {
        return resposta.analise;
      }
      if (ehRespostaDeErro(resposta)) {
        const { status, codigo, mensagem, retryAfterSegundos } = resposta.erro;
        throw new ErroApi(status, codigo, mensagem, retryAfterSegundos);
      }
      throw new ErroApi(500, "ERRO_INTERNO", MENSAGEM_GENERICA);
    },
  };
}
