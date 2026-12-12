import { z } from "zod";

// Tipos do loop do agente, das tools e da interface com o LLM (specs/002-agente.md, ADR-0002).

export type ResultadoTool = { ok: true; dados: unknown } | { ok: false; erro: string };

export interface Tool<P extends z.ZodType = z.ZodType> {
  name: string;
  /** Prompt para o modelo: quando usar a tool e o que ela devolve. */
  description: string;
  /** Schema zod dos argumentos (AG-04); vira JSON Schema para o provedor. */
  parametros: P;
  /** Recebe argumentos já validados; nunca lança (AG-05). */
  executar(args: z.infer<P>, contexto?: { signal?: AbortSignal }): Promise<ResultadoTool>;
}

/** Tool como o adaptador do LLM a enxerga. */
export interface DefinicaoTool {
  name: string;
  description: string;
  /** JSON Schema dos parâmetros. */
  parametros: Record<string, unknown>;
}

export function definicaoDaTool(tool: Tool): DefinicaoTool {
  const parametros = { ...(z.toJSONSchema(tool.parametros) as Record<string, unknown>) };
  delete parametros.$schema;
  return { name: tool.name, description: tool.description, parametros };
}

export interface ChamadaTool {
  id: string;
  nome: string;
  argumentos: unknown;
}

export type MensagemLLM =
  | { papel: "usuario"; conteudo: string }
  | { papel: "assistente"; conteudo: string; chamadas?: ChamadaTool[] }
  | { papel: "tool"; chamadaId: string; nome: string; conteudo: string };

export interface RespostaLLM {
  texto: string;
  chamadas: ChamadaTool[];
  tokens_entrada: number;
  tokens_saida: number;
}

export interface PedidoLLM {
  sistema: string;
  mensagens: MensagemLLM[];
  tools: DefinicaoTool[];
  signal?: AbortSignal;
}

/** Única fronteira entre o loop e um provedor de LLM (AG-14). */
export interface AdaptadorLLM {
  gerar(pedido: PedidoLLM): Promise<RespostaLLM>;
}
