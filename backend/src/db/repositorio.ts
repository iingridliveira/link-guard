import { and, count, desc, eq, gte, inArray } from "drizzle-orm";
import type { PgDatabase, PgQueryResultHKT } from "drizzle-orm/pg-core";
import { analises, toolCalls } from "./schema.js";
import type * as schema from "./schema.js";

// Aceita tanto o driver `postgres` (produção) quanto o PGlite (testes).
export type Banco = PgDatabase<PgQueryResultHKT, typeof schema>;

export const LIMITE_LISTAGEM = 50; // api.md: últimas 50 do cliente

export type Classificacao = "dangerous" | "suspicious" | "safe" | "inconclusive" | "refused";

export interface Veredito {
  classificacao: Classificacao;
  confianca: number;
  marca_imitada: string | null;
  motivos: string[];
  recomendacao: string;
  sinais_de_manipulacao: boolean;
}

export interface ToolCall {
  ordem: number;
  tool: string;
  argumentos: unknown;
  resultado_resumo: string;
  ok: boolean;
  latencia_ms: number;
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

export type AnaliseComToolCalls = Analise & { tool_calls: ToolCall[] };

export interface NovaAnalise {
  texto: string;
  url_analisada: string;
  outras_urls: number;
  veredito: Veredito;
  tokens_entrada: number;
  tokens_saida: number;
  custo_usd: number;
  latencia_ms: number;
  tool_calls: ToolCall[];
}

type LinhaAnalise = typeof analises.$inferSelect;
type LinhaToolCall = typeof toolCalls.$inferSelect;

function paraAnalise(l: LinhaAnalise): Analise {
  return {
    id: l.id,
    criada_em: l.criadaEm.toISOString(),
    texto: l.texto,
    url_analisada: l.urlAnalisada,
    outras_urls: l.outrasUrls,
    veredito: {
      classificacao: l.classificacao,
      confianca: l.confianca,
      marca_imitada: l.marcaImitada,
      motivos: l.motivos,
      recomendacao: l.recomendacao,
      sinais_de_manipulacao: l.sinaisDeManipulacao,
    },
    tokens_entrada: l.tokensEntrada,
    tokens_saida: l.tokensSaida,
    custo_usd: l.custoUsd,
    latencia_ms: l.latenciaMs,
  };
}

function paraToolCall(l: LinhaToolCall): ToolCall {
  return {
    ordem: l.ordem,
    tool: l.tool,
    argumentos: l.argumentos,
    resultado_resumo: l.resultadoResumo,
    ok: l.ok,
    latencia_ms: l.latenciaMs,
  };
}

export function criarRepositorio(db: Banco) {
  return {
    /** HI-01: grava a análise e seus tool calls numa transação só. */
    async criar(clienteId: string, nova: NovaAnalise): Promise<AnaliseComToolCalls> {
      return db.transaction(async (tx) => {
        const [linha] = await tx
          .insert(analises)
          .values({
            clienteId,
            texto: nova.texto,
            urlAnalisada: nova.url_analisada,
            outrasUrls: nova.outras_urls,
            classificacao: nova.veredito.classificacao,
            confianca: nova.veredito.confianca,
            marcaImitada: nova.veredito.marca_imitada,
            motivos: nova.veredito.motivos,
            recomendacao: nova.veredito.recomendacao,
            sinaisDeManipulacao: nova.veredito.sinais_de_manipulacao,
            tokensEntrada: nova.tokens_entrada,
            tokensSaida: nova.tokens_saida,
            custoUsd: nova.custo_usd,
            latenciaMs: nova.latencia_ms,
          })
          .returning();
        if (!linha) throw new Error("Insert de análise não devolveu linha.");

        let calls: LinhaToolCall[] = [];
        if (nova.tool_calls.length > 0) {
          calls = await tx
            .insert(toolCalls)
            .values(
              nova.tool_calls.map((c) => ({
                analiseId: linha.id,
                ordem: c.ordem,
                tool: c.tool,
                argumentos: c.argumentos ?? null,
                resultadoResumo: c.resultado_resumo,
                ok: c.ok,
                latenciaMs: c.latencia_ms,
              })),
            )
            .returning();
        }
        return {
          ...paraAnalise(linha),
          tool_calls: calls.sort((a, b) => a.ordem - b.ordem).map(paraToolCall),
        };
      });
    },

    /** HI-02: mais recentes primeiro, só do cliente. */
    async listar(clienteId: string, limite = LIMITE_LISTAGEM): Promise<Analise[]> {
      const linhas = await db
        .select()
        .from(analises)
        .where(eq(analises.clienteId, clienteId))
        .orderBy(desc(analises.criadaEm), desc(analises.id))
        .limit(Math.min(limite, LIMITE_LISTAGEM));
      return linhas.map(paraAnalise);
    },

    /** API-03: análise de outro cliente = null, igual a inexistente. */
    async buscar(clienteId: string, id: string): Promise<AnaliseComToolCalls | null> {
      const [linha] = await db
        .select()
        .from(analises)
        .where(and(eq(analises.id, id), eq(analises.clienteId, clienteId)));
      if (!linha) return null;
      const calls = await db
        .select()
        .from(toolCalls)
        .where(inArray(toolCalls.analiseId, [linha.id]))
        .orderBy(toolCalls.ordem);
      return { ...paraAnalise(linha), tool_calls: calls.map(paraToolCall) };
    },

    /** API-10: quantas análises (de todos os clientes) foram criadas desde `desde`. */
    async contarDesde(desde: Date): Promise<number> {
      const [linha] = await db
        .select({ total: count() })
        .from(analises)
        .where(gte(analises.criadaEm, desde));
      return Number(linha?.total ?? 0);
    },

    /** HI-06: apaga (tool calls vão em cascata). Devolve false se não for do cliente. */
    async apagar(clienteId: string, id: string): Promise<boolean> {
      const apagadas = await db
        .delete(analises)
        .where(and(eq(analises.id, id), eq(analises.clienteId, clienteId)))
        .returning({ id: analises.id });
      return apagadas.length > 0;
    },
  };
}

export type Repositorio = ReturnType<typeof criarRepositorio>;
