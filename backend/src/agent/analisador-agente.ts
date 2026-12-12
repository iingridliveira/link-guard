import { readFileSync } from "node:fs";
import { executarAgente } from "./loop.js";
import type { Analisador, PedidoAnalise, ResultadoAnalise } from "./porta.js";
import { toolsDoAgente } from "./tools/index.js";
import type { AdaptadorLLM, Tool } from "./tipos.js";

/** AG-12: o prompt de sistema vive em arquivo, não em string no código. */
export function lerPromptSistema(): string {
  return readFileSync(new URL("./prompts/sistema.md", import.meta.url), "utf8");
}

export interface OpcoesAnalisadorAgente {
  /** Uma instância por análise: o adaptador pode guardar estado da conversa (ex.: assinaturas do Gemini). */
  criarLlm: () => AdaptadorLLM;
  modelo: string;
  maxIteracoes?: number;
  timeoutToolMs?: number;
  tools?: Tool[];
  sistema?: string;
}

/** `Analisador` real: loop do agente + tools + adaptador de LLM. */
export class AnalisadorAgente implements Analisador {
  private readonly sistema: string;

  constructor(private readonly opcoes: OpcoesAnalisadorAgente) {
    this.sistema = opcoes.sistema ?? lerPromptSistema();
  }

  analisar(pedido: PedidoAnalise): Promise<ResultadoAnalise> {
    return executarAgente(
      { texto: pedido.texto, url: pedido.url, signal: pedido.signal },
      {
        llm: this.opcoes.criarLlm(),
        tools: this.opcoes.tools ?? toolsDoAgente,
        sistema: this.sistema,
        modelo: this.opcoes.modelo,
        maxIteracoes: this.opcoes.maxIteracoes,
        timeoutToolMs: this.opcoes.timeoutToolMs,
      },
    );
  }
}
