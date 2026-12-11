CREATE TABLE "analises" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"cliente_id" uuid NOT NULL,
	"texto" text,
	"url_analisada" text NOT NULL,
	"outras_urls" integer DEFAULT 0 NOT NULL,
	"classificacao" text NOT NULL,
	"confianca" double precision NOT NULL,
	"marca_imitada" text,
	"motivos" jsonb NOT NULL,
	"recomendacao" text NOT NULL,
	"sinais_de_manipulacao" boolean NOT NULL,
	"tokens_entrada" integer DEFAULT 0 NOT NULL,
	"tokens_saida" integer DEFAULT 0 NOT NULL,
	"custo_usd" double precision DEFAULT 0 NOT NULL,
	"latencia_ms" integer DEFAULT 0 NOT NULL,
	"criada_em" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "tool_calls" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"analise_id" uuid NOT NULL,
	"ordem" integer NOT NULL,
	"tool" text NOT NULL,
	"argumentos" jsonb,
	"resultado_resumo" text NOT NULL,
	"ok" boolean NOT NULL,
	"latencia_ms" integer NOT NULL
);
--> statement-breakpoint
ALTER TABLE "tool_calls" ADD CONSTRAINT "tool_calls_analise_id_analises_id_fk" FOREIGN KEY ("analise_id") REFERENCES "public"."analises"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "analises_cliente_criada_idx" ON "analises" USING btree ("cliente_id","criada_em");--> statement-breakpoint
CREATE INDEX "tool_calls_analise_idx" ON "tool_calls" USING btree ("analise_id","ordem");