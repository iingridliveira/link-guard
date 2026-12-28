import type { AdaptadorLLM, ChamadaTool, PedidoLLM, RespostaLLM } from "../tipos.js";

export type RespostaRoteirizada = Partial<Omit<RespostaLLM, "chamadas">> & {
  chamadas?: ChamadaTool[];
};

/**
 * LLM de mentira para testes, dev e e2e (LLM_PROVIDER=falso).
 * Com roteiro, devolve as respostas na ordem (e falha quando acaba).
 * Sem roteiro, chama `analisar_url` (quando disponível) e depois `registrar_veredito` com um veredito determinístico pela URL.
 */
export class LlmFalso implements AdaptadorLLM {
  private proxima = 0;

  constructor(private readonly roteiro?: RespostaRoteirizada[]) {}

  async gerar(pedido: PedidoLLM): Promise<RespostaLLM> {
    if (!this.roteiro) return vereditoDeterministico(pedido);
    const passo = this.roteiro[this.proxima++];
    if (!passo) throw new Error("LlmFalso: o roteiro acabou antes do fim do loop.");
    return {
      texto: passo.texto ?? "",
      chamadas: passo.chamadas ?? [],
      tokens_entrada: passo.tokens_entrada ?? 0,
      tokens_saida: passo.tokens_saida ?? 0,
    };
  }
}

function vereditoDeterministico(pedido: PedidoLLM): RespostaLLM {
  const primeira = pedido.mensagens.find((m) => m.papel === "usuario");
  const texto = primeira?.conteudo ?? "";
  const url = /https?:\/\/[^\s]+/i.exec(texto)?.[0] ?? "";
  const jaConsultou = pedido.mensagens.some((m) => m.papel === "tool");
  if (url && !jaConsultou && pedido.tools.some((t) => t.name === "analisar_url")) {
    return {
      texto: "",
      chamadas: [{ id: "falso-0", nome: "analisar_url", argumentos: { url } }],
      tokens_entrada: 0,
      tokens_saida: 0,
    };
  }
  const host = URL.canParse(url) ? new URL(url).hostname.toLowerCase() : "";
  const golpe = /falso|golpe|phishing|login|promo/.test(host);
  const veredito = golpe
    ? {
        classificacao: "dangerous",
        confianca: 0.9,
        marca_imitada: null,
        motivos: ["O endereço tem sinais típicos de golpe."],
        recomendacao: "Não clique no link nem informe dados pessoais.",
        sinais_de_manipulacao: false,
      }
    : {
        classificacao: "safe",
        confianca: 0.6,
        marca_imitada: null,
        motivos: ["Nenhum sinal de golpe encontrado no endereço."],
        recomendacao: "Mesmo assim, confirme com quem enviou antes de informar dados.",
        sinais_de_manipulacao: false,
      };
  return {
    texto: "",
    chamadas: [{ id: "falso-1", nome: "registrar_veredito", argumentos: veredito }],
    // Zero: nada foi cobrado, e tokens inventados viravam custo de modelo real no histórico.
    tokens_entrada: 0,
    tokens_saida: 0,
  };
}
