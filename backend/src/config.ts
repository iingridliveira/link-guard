import { z } from "zod";

const EnvSchema = z.object({
  PORT: z.coerce.number().int().min(1).max(65535).default(3333),
  HOST: z.string().min(1).default("0.0.0.0"),
  // Origens permitidas no CORS, separadas por vírgula.
  CORS_ORIGENS: z.string().default("http://localhost:5173"),
});

export interface Config {
  porta: number;
  host: string;
  corsOrigens: string[];
}

export function carregarConfig(env: Record<string, string | undefined> = process.env): Config {
  const e = EnvSchema.parse(env);
  return {
    porta: e.PORT,
    host: e.HOST,
    corsOrigens: e.CORS_ORIGENS.split(",")
      .map((o) => o.trim())
      .filter((o) => o.length > 0),
  };
}
