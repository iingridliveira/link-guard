import { GoogleGenAI } from "@google/genai";
import type { AdaptadorLLM, ChamadaTool, MensagemLLM, PedidoLLM, RespostaLLM } from "../tipos.js";

// Único arquivo que importa o SDK do Gemini (AG-14). Erro do SDK (inclusive 429) é lançado: AG-15.

interface ParteGemini {
  text?: string;
  thought?: boolean;
  thoughtSignature?: string;
  functionCall?: { id?: string; name?: string; args?: Record<string, unknown> };
  functionResponse?: { id?: string; name: string; response: Record<string, unknown> };
}

interface ConteudoGemini {
  role: "user" | "model";
  parts: ParteGemini[];
}

export interface RespostaGemini {
  candidates?: { content?: { parts?: ParteGemini[] } }[];
  usageMetadata?: {
    promptTokenCount?: number;
    candidatesTokenCount?: number;
    thoughtsTokenCount?: number;
  };
}

type NivelRaciocinio = "minimal" | "low" | "medium" | "high";
/** Nível de raciocínio do Gemini (env `LLM_THINKING`); `low` por padrão para caber nos 20 s da API-06. */
function nivelDeRaciocinio(): NivelRaciocinio {
  const v = process.env.LLM_THINKING;
  return v === "minimal" || v === "medium" || v === "high" ? v : "low";
}

/** Parte do SDK que o adaptador usa; injetável nos testes. */
export interface ClienteGemini {
  models: {
    generateContent(params: {
      model: string;
      contents: ConteudoGemini[];
      config: {
        systemInstruction: string;
        tools: {
          functionDeclarations: {
            name: string;
            description: string;
            parametersJsonSchema: Record<string, unknown>;
          }[];
        }[];
        abortSignal?: AbortSignal;
        thinkingConfig?: { thinkingLevel?: "minimal" | "low" | "medium" | "high" };
      };
    }): Promise<RespostaGemini>;
  };
}

export interface OpcoesGemini {
  apiKey: string;
  modelo: string;
}

export function criarClienteGemini(apiKey: string): ClienteGemini {
  return new GoogleGenAI({ apiKey }) as unknown as ClienteGemini;
}

export class AdaptadorGemini implements AdaptadorLLM {
  /** Gemini 3 exige devolver a thoughtSignature da chamada de função; guardada por id da chamada. */
  private readonly assinaturas = new Map<string, string>();
  private contador = 0;

  constructor(
    private readonly cliente: ClienteGemini,
    private readonly modelo: string,
  ) {}

  async gerar(pedido: PedidoLLM): Promise<RespostaLLM> {
    const resposta = await this.cliente.models.generateContent({
      model: this.modelo,
      contents: this.converterMensagens(pedido.mensagens),
      config: {
        systemInstruction: pedido.sistema,
        tools: [
          {
            functionDeclarations: pedido.tools.map((t) => ({
              name: t.name,
              description: t.description,
              parametersJsonSchema: t.parametros,
            })),
          },
        ],
        ...(pedido.signal ? { abortSignal: pedido.signal } : {}),
        // Raciocínio curto: com o padrão, cada chamada levava 15–30 s e a análise passava dos 20 s da API-06.
        thinkingConfig: { thinkingLevel: nivelDeRaciocinio() },
      },
    });

    const partes = resposta.candidates?.[0]?.content?.parts ?? [];
    const textos: string[] = [];
    const chamadas: ChamadaTool[] = [];
    for (const parte of partes) {
      if (parte.functionCall?.name) {
        const id = `gemini-${++this.contador}`;
        if (parte.thoughtSignature) this.assinaturas.set(id, parte.thoughtSignature);
        chamadas.push({
          id,
          nome: parte.functionCall.name,
          argumentos: parte.functionCall.args ?? {},
        });
      } else if (typeof parte.text === "string" && !parte.thought) {
        textos.push(parte.text);
      }
    }

    const uso = resposta.usageMetadata;
    return {
      texto: textos.join(""),
      chamadas,
      tokens_entrada: uso?.promptTokenCount ?? 0,
      // Tokens de raciocínio são cobrados como saída.
      tokens_saida: (uso?.candidatesTokenCount ?? 0) + (uso?.thoughtsTokenCount ?? 0),
    };
  }

  private converterMensagens(mensagens: MensagemLLM[]): ConteudoGemini[] {
    const saida: ConteudoGemini[] = [];
    for (const m of mensagens) {
      if (m.papel === "usuario") {
        saida.push({ role: "user", parts: [{ text: m.conteudo }] });
      } else if (m.papel === "assistente") {
        const parts: ParteGemini[] = [];
        if (m.conteudo) parts.push({ text: m.conteudo });
        for (const c of m.chamadas ?? []) {
          const assinatura = this.assinaturas.get(c.id);
          parts.push({
            functionCall: { name: c.nome, args: argumentosComoObjeto(c.argumentos) },
            ...(assinatura ? { thoughtSignature: assinatura } : {}),
          });
        }
        if (parts.length === 0) parts.push({ text: "" });
        saida.push({ role: "model", parts });
      } else {
        // Respostas de várias tools da mesma rodada vão juntas, num único turno do usuário.
        const parte: ParteGemini = {
          functionResponse: { name: m.nome, response: { resultado: m.conteudo } },
        };
        const anterior = saida.at(-1);
        if (anterior?.role === "user" && anterior.parts.every((p) => p.functionResponse)) {
          anterior.parts.push(parte);
        } else {
          saida.push({ role: "user", parts: [parte] });
        }
      }
    }
    return saida;
  }
}

function argumentosComoObjeto(argumentos: unknown): Record<string, unknown> {
  return typeof argumentos === "object" && argumentos !== null && !Array.isArray(argumentos)
    ? (argumentos as Record<string, unknown>)
    : {};
}

export function criarAdaptadorGemini(opcoes: OpcoesGemini): AdaptadorGemini {
  return new AdaptadorGemini(criarClienteGemini(opcoes.apiKey), opcoes.modelo);
}
