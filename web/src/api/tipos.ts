// Tipos de specs/api.md. Mudança aqui exige mudança no contrato (aprovação dos dois).

export type Classificacao = "dangerous" | "suspicious" | "safe" | "inconclusive" | "refused";

export interface Veredito {
  classificacao: Classificacao;
  confianca: number; // 0 a 1
  marca_imitada: string | null;
  motivos: string[]; // 1 a 5
  recomendacao: string;
  sinais_de_manipulacao: boolean;
}

export interface Analise {
  id: string;
  criada_em: string;
  texto: string | null;
  url_analisada: string;
  outras_urls: number;
  veredito: Veredito;
  tokens_entrada: number;
  tokens_saida: number;
  custo_usd: number;
  latencia_ms: number;
}

export interface ToolCall {
  ordem: number;
  tool: string;
  argumentos: unknown;
  resultado_resumo: string; // até 2 KB
  ok: boolean;
  latencia_ms: number;
}

/** `GET /api/analises/:id` */
export type AnaliseDetalhe = Analise & { tool_calls: ToolCall[] };

export interface CorpoErro {
  erro: { codigo: string; mensagem: string };
}

/** O que o site precisa da API nesta etapa. A implementação real e a simulada seguem a mesma interface. */
export interface ApiAnalises {
  criarAnalise(texto: string, signal?: AbortSignal): Promise<Analise>;
  /** HI-02: últimas 50 do cliente, da mais recente para a mais antiga (a ordem vem da API). */
  listarAnalises(signal?: AbortSignal): Promise<Analise[]>;
  /** HI-03 */
  obterAnalise(id: string, signal?: AbortSignal): Promise<AnaliseDetalhe>;
  /** HI-06 */
  apagarAnalise(id: string, signal?: AbortSignal): Promise<void>;
}

/** Erro da API (corpo `Erro`) ou de rede (`SEM_CONEXAO`, status 0, só do cliente). */
export class ErroApi extends Error {
  constructor(
    readonly status: number,
    readonly codigo: string,
    readonly mensagem: string,
    readonly retryAfterSegundos: number | null = null,
  ) {
    super(mensagem);
    this.name = "ErroApi";
  }
}

// API-08: só estes códigos oferecem "Tentar de novo". SEM_CONEXAO é do cliente (a API nem respondeu).
const CODIGOS_COM_NOVA_TENTATIVA = new Set([
  "BANCO_INDISPONIVEL",
  "LLM_INDISPONIVEL",
  "LIMITE_EXCEDIDO",
  "SEM_CONEXAO",
]);

export function podeTentarDeNovo(codigo: string): boolean {
  return CODIGOS_COM_NOVA_TENTATIVA.has(codigo);
}

export const MENSAGEM_GENERICA = "Algo deu errado do nosso lado. Tente de novo em instantes.";
export const MENSAGEM_SEM_CONEXAO =
  "Não conseguimos falar com o servidor. Confira sua internet e tente de novo.";
