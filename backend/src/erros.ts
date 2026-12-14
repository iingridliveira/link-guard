// Erros no formato `Erro` de specs/api.md (API-02, API-08). Mensagens em pt-BR, prontas para a tela.

export type CodigoErro =
  | "CLIENTE_ID_INVALIDO"
  | "CORPO_INVALIDO"
  | "SEM_LINK"
  | "TEXTO_LONGO"
  | "NAO_ENCONTRADA"
  | "LIMITE_EXCEDIDO"
  | "BANCO_INDISPONIVEL"
  | "LLM_INDISPONIVEL"
  | "ERRO_INTERNO"
  // S7b (mural)
  | "ANALISE_NAO_ELEGIVEL"
  | "JA_PUBLICADA"
  | "PROPOSTA_INVALIDA";

export const MENSAGENS: Record<CodigoErro, string> = {
  CLIENTE_ID_INVALIDO:
    "Identificador do cliente ausente ou inválido. Recarregue a página e tente de novo.",
  CORPO_INVALIDO: "Não foi possível ler o pedido. Confira o texto enviado e tente de novo.",
  SEM_LINK: "Não encontrei nenhum link para analisar.",
  TEXTO_LONGO: "O texto é longo demais. Envie até 5.000 caracteres.",
  NAO_ENCONTRADA: "Não encontramos o que você procurou.",
  LIMITE_EXCEDIDO: "Muitos pedidos em pouco tempo. Aguarde um instante e tente de novo.",
  BANCO_INDISPONIVEL: "O armazenamento está fora do ar agora. Tente de novo em instantes.",
  LLM_INDISPONIVEL: "A análise está indisponível agora. Tente de novo em instantes.",
  ERRO_INTERNO: "Ocorreu um erro inesperado. Tente de novo em instantes.",
  ANALISE_NAO_ELEGIVEL: "Esta análise não pode ser publicada no mural.",
  JA_PUBLICADA: "Esta análise já foi publicada no mural.",
  PROPOSTA_INVALIDA: "A prévia não vale mais. Gere uma nova prévia antes de publicar.",
};

export class ErroApi extends Error {
  constructor(
    readonly status: number,
    readonly codigo: CodigoErro,
    readonly cabecalhos: Record<string, string> = {},
  ) {
    super(MENSAGENS[codigo]);
    this.name = "ErroApi";
  }
}

export interface CorpoErro {
  erro: { codigo: CodigoErro; mensagem: string };
}

export function corpoErro(codigo: CodigoErro): CorpoErro {
  return { erro: { codigo, mensagem: MENSAGENS[codigo] } };
}
