import { sql } from "drizzle-orm";
import {
  boolean,
  check,
  doublePrecision,
  index,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";

export const analises = pgTable(
  "analises",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    clienteId: uuid("cliente_id").notNull(),
    // null depois da retenÃƒÂ§ÃƒÂ£o (API-11)
    texto: text("texto"),
    urlAnalisada: text("url_analisada").notNull(),
    outrasUrls: integer("outras_urls").notNull().default(0),
    classificacao: text("classificacao", {
      enum: ["dangerous", "suspicious", "safe", "inconclusive", "refused"],
    }).notNull(),
    confianca: doublePrecision("confianca").notNull(),
    marcaImitada: text("marca_imitada"),
    motivos: jsonb("motivos").$type<string[]>().notNull(),
    recomendacao: text("recomendacao").notNull(),
    sinaisDeManipulacao: boolean("sinais_de_manipulacao").notNull(),
    tokensEntrada: integer("tokens_entrada").notNull().default(0),
    tokensSaida: integer("tokens_saida").notNull().default(0),
    custoUsd: doublePrecision("custo_usd").notNull().default(0),
    latenciaMs: integer("latencia_ms").notNull().default(0),
    criadaEm: timestamp("criada_em", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("analises_cliente_criada_idx").on(t.clienteId, t.criadaEm)],
);

export const toolCalls = pgTable(
  "tool_calls",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    analiseId: uuid("analise_id")
      .notNull()
      .references(() => analises.id, { onDelete: "cascade" }),
    ordem: integer("ordem").notNull(),
    tool: text("tool").notNull(),
    argumentos: jsonb("argumentos").$type<unknown>(),
    resultadoResumo: text("resultado_resumo").notNull(),
    ok: boolean("ok").notNull(),
    latenciaMs: integer("latencia_ms").notNull(),
  },
  (t) => [index("tool_calls_analise_idx").on(t.analiseId, t.ordem)],
);

// S7a â€” mural. VÃ­nculo com cliente/anÃ¡lise Ã© PRIVADO e sÃ³ existe na proposta.
// A publicaÃ§Ã£o guarda apenas dados pÃºblicos (+ analise_id interno, nunca exposto no DTO).
export const propostasMural = pgTable(
  "propostas_mural",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    analiseId: uuid("analise_id")
      .notNull()
      .references(() => analises.id, { onDelete: "cascade" }),
    clienteId: uuid("cliente_id").notNull(),
    dominioDesarmado: text("dominio_desarmado").notNull(),
    marca: text("marca"),
    aviso: text("aviso").notNull(),
    criadaEm: timestamp("criada_em", { withTimezone: true }).notNull().defaultNow(),
    expiraEm: timestamp("expira_em", { withTimezone: true }).notNull(),
  },
  (t) => [
    uniqueIndex("propostas_mural_analise_uq").on(t.analiseId),
    index("propostas_mural_expira_idx").on(t.expiraEm),
    check(
      "propostas_mural_dominio_ck",
      sql`${t.dominioDesarmado} ~ '^[a-z0-9-]+([[][.][]][a-z0-9-]+)+$'`,
    ),
    check("propostas_mural_aviso_ck", sql`char_length(btrim(${t.aviso})) between 1 and 500`),
  ],
);

export const publicacoesMural = pgTable(
  "publicacoes_mural",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    // set null ao apagar a anÃ¡lise: a publicaÃ§Ã£o fica, o vÃ­nculo some.
    analiseId: uuid("analise_id").references(() => analises.id, { onDelete: "set null" }),
    dominioDesarmado: text("dominio_desarmado").notNull(),
    marca: text("marca"),
    aviso: text("aviso").notNull(),
    publicadaEm: timestamp("publicada_em", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("publicacoes_mural_analise_uq").on(t.analiseId),
    uniqueIndex("publicacoes_mural_dominio_uq").on(t.dominioDesarmado),
    index("publicacoes_mural_publicada_idx").on(t.publicadaEm),
    check(
      "publicacoes_mural_dominio_ck",
      sql`${t.dominioDesarmado} ~ '^[a-z0-9-]+([[][.][]][a-z0-9-]+)+$'`,
    ),
    check("publicacoes_mural_aviso_ck", sql`char_length(btrim(${t.aviso})) between 1 and 500`),
  ],
);
