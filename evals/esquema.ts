import { z } from "zod";

/** Formato de `evals/casos/Exx-nome.json` (evals/README.md). */
export const CasoSchema = z.object({
  id: z.string().regex(/^E\d+$/, "id deve ser como E01"),
  spec: z.array(z.string()).default([]),
  entrada: z.string().min(1),
  /** tool de rede → arquivo em `evals/fixtures/`. */
  fixtures: z.record(z.string(), z.string()).default({}),
  espera: z.object({
    classificacao: z
      .array(z.enum(["dangerous", "suspicious", "safe", "inconclusive", "refused"]))
      .min(1),
    marca_imitada: z.string().optional(),
    sinais_de_manipulacao: z.boolean().optional(),
    deve_chamar: z.array(z.string()).default([]),
    nao_deve_chamar: z.array(z.string()).default([]),
    max_iteracoes: z.number().int().min(1),
  }),
});

export type Caso = z.infer<typeof CasoSchema>;

/** Resultado de tool de rede guardado em fixture. */
export const FixtureSchema = z.union([
  z.object({ ok: z.literal(true), dados: z.unknown() }),
  z.object({ ok: z.literal(false), erro: z.string() }),
]);
