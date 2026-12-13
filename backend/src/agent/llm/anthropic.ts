import Anthropic from "@anthropic-ai/sdk";
import type { AdaptadorLLM, ChamadaTool, MensagemLLM, PedidoLLM, RespostaLLM } from "../tipos.js";

// Único arquivo que importa o SDK da Anthropic (AG-14). Erro do SDK (inclusive 429/5xx) é lançado: AG-15.

const MAX_TOKENS = 1024;

type BlocoEntrada =
  | { type: "text"; text: string }
  | { type: "tool_use"; id: string; name: string; input: Record<string, unknown> }
  | { type: "tool_result"; tool_use_id: string; content: string };

interface MensagemAnthropic {
  role: "user" | "assistant";
  content: string | BlocoEntrada[];
}

export interface RespostaAnthropic {
  content: (
    | { type: "text"; text: string }
    | { type: "tool_use"; id: string; name: string; input: unknown }
    | { type: string }
  )[];
  usage?: { input_tokens?: number; output_tokens?: number };
}

/** Parte do SDK que o adaptador usa; injetável nos testes. */
export interface ClienteAnthropic {
  messages: {
    create(
      params: {
        model: string;
        max_tokens: number;
        system: string;
        tools: { name: string; description: string; input_schema: Record<string, unknown> }[];
        messages: MensagemAnthropic[];
      },
      opcoes?: { signal?: AbortSignal },
    ): Promise<RespostaAnthropic>;
  };
}

export interface OpcoesAnthropic {
  apiKey: string;
  modelo: string;
  /** Provedor compatível em outra URL (`ANTHROPIC_BASE_URL`). */
  baseUrl?: string;
}

export function criarClienteAnthropic(apiKey: string, baseUrl?: string): ClienteAnthropic {
  return new Anthropic({
    apiKey,
    // No máximo 1 nova tentativa: o SDK tenta 2 vezes por padrão, o que consome os 20 s da API-06.
    maxRetries: 1,
    ...(baseUrl ? { baseURL: baseUrl } : {}),
  }) as unknown as ClienteAnthropic;
}

export class AdaptadorAnthropic implements AdaptadorLLM {
  constructor(
    private readonly cliente: ClienteAnthropic,
    private readonly modelo: string,
  ) {}

  async gerar(pedido: PedidoLLM): Promise<RespostaLLM> {
    const resposta = await this.cliente.messages.create(
      {
        model: this.modelo,
        max_tokens: MAX_TOKENS,
        system: pedido.sistema,
        tools: pedido.tools.map((t) => ({
          name: t.name,
          description: t.description,
          input_schema: t.parametros,
        })),
        messages: converterMensagens(pedido.mensagens),
      },
      pedido.signal ? { signal: pedido.signal } : undefined,
    );

    const textos: string[] = [];
    const chamadas: ChamadaTool[] = [];
    for (const bloco of resposta.content) {
      if (bloco.type === "text" && "text" in bloco) {
        textos.push(bloco.text);
      } else if (bloco.type === "tool_use" && "id" in bloco) {
        chamadas.push({ id: bloco.id, nome: bloco.name, argumentos: bloco.input ?? {} });
      }
    }

    return {
      texto: textos.join(""),
      chamadas,
      tokens_entrada: resposta.usage?.input_tokens ?? 0,
      tokens_saida: resposta.usage?.output_tokens ?? 0,
    };
  }
}

function converterMensagens(mensagens: MensagemLLM[]): MensagemAnthropic[] {
  const saida: MensagemAnthropic[] = [];
  for (const m of mensagens) {
    if (m.papel === "usuario") {
      saida.push({ role: "user", content: m.conteudo });
    } else if (m.papel === "assistente") {
      const blocos: BlocoEntrada[] = [];
      if (m.conteudo) blocos.push({ type: "text", text: m.conteudo });
      for (const c of m.chamadas ?? []) {
        blocos.push({
          type: "tool_use",
          id: c.id,
          name: c.nome,
          input: argumentosComoObjeto(c.argumentos),
        });
      }
      if (blocos.length === 0) blocos.push({ type: "text", text: "(sem resposta)" });
      saida.push({ role: "assistant", content: blocos });
    } else {
      // Resultados de várias tools da mesma rodada vão juntos, num único turno do usuário.
      const bloco: BlocoEntrada = {
        type: "tool_result",
        tool_use_id: m.chamadaId,
        content: m.conteudo,
      };
      const anterior = saida.at(-1);
      if (
        anterior?.role === "user" &&
        Array.isArray(anterior.content) &&
        anterior.content.every((b) => b.type === "tool_result")
      ) {
        anterior.content.push(bloco);
      } else {
        saida.push({ role: "user", content: [bloco] });
      }
    }
  }
  return saida;
}

function argumentosComoObjeto(argumentos: unknown): Record<string, unknown> {
  return typeof argumentos === "object" && argumentos !== null && !Array.isArray(argumentos)
    ? (argumentos as Record<string, unknown>)
    : {};
}

export function criarAdaptadorAnthropic(opcoes: OpcoesAnthropic): AdaptadorAnthropic {
  return new AdaptadorAnthropic(
    criarClienteAnthropic(opcoes.apiKey, opcoes.baseUrl),
    opcoes.modelo,
  );
}
