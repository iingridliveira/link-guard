CREATE TABLE "propostas_mural" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"analise_id" uuid NOT NULL,
	"cliente_id" uuid NOT NULL,
	"dominio_desarmado" text NOT NULL,
	"marca" text,
	"aviso" text NOT NULL,
	"criada_em" timestamp with time zone DEFAULT now() NOT NULL,
	"expira_em" timestamp with time zone NOT NULL,
	CONSTRAINT "propostas_mural_dominio_ck" CHECK ("propostas_mural"."dominio_desarmado" ~ '^[a-z0-9-]+([[][.][]][a-z0-9-]+)+$'),
	CONSTRAINT "propostas_mural_aviso_ck" CHECK (char_length(btrim("propostas_mural"."aviso")) between 1 and 500)
);
--> statement-breakpoint
CREATE TABLE "publicacoes_mural" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"analise_id" uuid,
	"dominio_desarmado" text NOT NULL,
	"marca" text,
	"aviso" text NOT NULL,
	"publicada_em" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "publicacoes_mural_dominio_ck" CHECK ("publicacoes_mural"."dominio_desarmado" ~ '^[a-z0-9-]+([[][.][]][a-z0-9-]+)+$'),
	CONSTRAINT "publicacoes_mural_aviso_ck" CHECK (char_length(btrim("publicacoes_mural"."aviso")) between 1 and 500)
);
--> statement-breakpoint
ALTER TABLE "propostas_mural" ADD CONSTRAINT "propostas_mural_analise_id_analises_id_fk" FOREIGN KEY ("analise_id") REFERENCES "public"."analises"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "publicacoes_mural" ADD CONSTRAINT "publicacoes_mural_analise_id_analises_id_fk" FOREIGN KEY ("analise_id") REFERENCES "public"."analises"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "propostas_mural_analise_uq" ON "propostas_mural" USING btree ("analise_id");--> statement-breakpoint
CREATE INDEX "propostas_mural_expira_idx" ON "propostas_mural" USING btree ("expira_em");--> statement-breakpoint
CREATE UNIQUE INDEX "publicacoes_mural_analise_uq" ON "publicacoes_mural" USING btree ("analise_id");--> statement-breakpoint
CREATE INDEX "publicacoes_mural_publicada_idx" ON "publicacoes_mural" USING btree ("publicada_em");