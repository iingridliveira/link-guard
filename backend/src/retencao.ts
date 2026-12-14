import { and, isNotNull, lt } from "drizzle-orm";
import { fileURLToPath } from "node:url";
import { carregarConfig } from "./config.js";
import { apagarPropostasExpiradasEmLote } from "./db/mural.js";
import type { Banco } from "./db/repositorio.js";
import { analises } from "./db/schema.js";

const DIA_MS = 24 * 3600 * 1000;

export interface OpcoesRetencao {
  dias: number;
  /** Relógio injetável (ms desde a época). */
  agora?: () => number;
  /** Máximo de propostas expiradas do mural removidas por execução. */
  limitePropostasMural?: number;
}

/**
 * API-11: põe `texto = null` nas análises mais velhas que `dias`; o resto da linha e os tool calls ficam.
 * Também remove em lote limitado propostas expiradas do mural (MU-02), mesmo com a flag desligada.
 */
export async function aplicarRetencao(db: Banco, opcoes: OpcoesRetencao): Promise<number> {
  const agoraMs = (opcoes.agora ?? Date.now)();
  const corte = new Date(agoraMs - opcoes.dias * DIA_MS);
  const afetadas = await db
    .update(analises)
    .set({ texto: null })
    .where(and(lt(analises.criadaEm, corte), isNotNull(analises.texto)))
    .returning({ id: analises.id });
  await apagarPropostasExpiradasEmLote(db, new Date(agoraMs), opcoes.limitePropostasMural);
  return afetadas.length;
}

/** API-11: a limpeza roda uma vez ao iniciar e depois a cada `intervaloMs` (24 h); o timer não segura o processo. */
export function agendarRetencao(
  executar: () => Promise<unknown>,
  opcoes: { intervaloMs?: number; aoFalhar?: (err: unknown) => void } = {},
): { parar: () => void } {
  const rodar = () => {
    executar().catch((err: unknown) => opcoes.aoFalhar?.(err));
  };
  rodar();
  const timer = setInterval(rodar, opcoes.intervaloMs ?? DIA_MS);
  timer.unref();
  return { parar: () => clearInterval(timer) };
}

// Script: `npm run retencao -w backend`.
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const url = process.env.DATABASE_URL;
  if (!url) {
    console.error("DATABASE_URL não definida.");
    process.exit(1);
  }
  const { criarBanco } = await import("./db/cliente.js");
  const { db, encerrar } = criarBanco(url);
  try {
    const { retencaoTextoDias } = carregarConfig();
    const n = await aplicarRetencao(db, { dias: retencaoTextoDias });
    console.log(
      `Retenção: texto apagado em ${n} análise(s) com mais de ${retencaoTextoDias} dia(s).`,
    );
  } finally {
    await encerrar();
  }
}
