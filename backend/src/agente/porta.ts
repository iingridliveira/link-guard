import type { NovaAnalise } from "../db/repositorio.js";

// Fronteira entre a rota e o agente. O loop real entra no S3; até lá, o AnalisadorFalso.

export interface PedidoAnalise {
  texto: string;
  /** Primeira URL http(s) do texto (API-05). */
  url: string;
  outrasUrls: number;
  /** Disparado quando a rota desiste (ex.: passou de 20 s, API-06). */
  signal: AbortSignal;
}

export type ResultadoAnalise = Omit<NovaAnalise, "texto" | "url_analisada" | "outras_urls">;

export interface Analisador {
  analisar(pedido: PedidoAnalise): Promise<ResultadoAnalise>;
}

/** Determinístico, sem rede: para testes, dev e e2e (LLM_PROVIDER=falso). */
export class AnalisadorFalso implements Analisador {
  async analisar(pedido: PedidoAnalise): Promise<ResultadoAnalise> {
    const host = URL.canParse(pedido.url) ? new URL(pedido.url).hostname.toLowerCase() : "";
    const golpe = /falso|golpe|phishing|login|promo/.test(host);
    return {
      veredito: golpe
        ? {
            classificacao: "dangerous",
            confianca: 0.9,
            marca_imitada: null,
            motivos: ["O endereço tem sinais típicos de golpe."],
            recomendacao: "Não clique no link nem informe dados pessoais.",
            sinais_de_manipulacao: true,
          }
        : {
            classificacao: "safe",
            confianca: 0.6,
            marca_imitada: null,
            motivos: ["Nenhum sinal de golpe encontrado no endereço."],
            recomendacao: "Mesmo assim, confirme com quem enviou antes de informar dados.",
            sinais_de_manipulacao: false,
          },
      tokens_entrada: 0,
      tokens_saida: 0,
      custo_usd: 0,
      latencia_ms: 1,
      tool_calls: [],
    };
  }
}

/** Usado em produção enquanto não há agente real (S3): toda análise responde 503 LLM_INDISPONIVEL. */
export class AnalisadorIndisponivel implements Analisador {
  async analisar(): Promise<ResultadoAnalise> {
    throw new Error("Nenhum provedor de LLM configurado.");
  }
}
