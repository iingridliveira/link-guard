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
  | "ERRO_INTERNO";

export const MENSAGENS: Record<CodigoErro, string> = {
  CLIENTE_ID_INVALIDO:
    "Identificador do cliente ausente ou inválido. Recarregue a página e tente de novo.",
  CORPO_INVALIDO: "Não foi possível ler o pedido. Confira o texto enviado e tente de novo.",
  SEM_LINK: "Não encontramos nenhum link no texto. Cole a mensagem completa, com o link.",
  TEXTO_LONGO: "O texto é longo demais. Envie até 5.000 caracteres.",
  NAO_ENCONTRADA: "Não encontramos o que você procurou.",
  LIMITE_EXCEDIDO: "Muitos pedidos em pouco tempo. Aguarde um instante e tente de novo.",
  BANCO_INDISPONIVEL: "O armazenamento está fora do ar agora. Tente de novo em instantes.",
  LLM_INDISPONIVEL: "A análise está indisponível agora. Tente de novo em instantes.",
  ERRO_INTERNO: "Ocorreu um erro inesperado. Tente de novo em instantes.",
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
