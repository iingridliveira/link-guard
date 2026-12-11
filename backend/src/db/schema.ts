import {
  boolean,
  doublePrecision,
  index,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
  uuid,
} from "drizzle-orm/pg-core";

export const analises = pgTable(
  "analises",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    clienteId: uuid("cliente_id").notNull(),
    // null depois da retenção (API-11)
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
