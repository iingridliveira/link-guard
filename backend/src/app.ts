import Fastify, { type FastifyInstance } from "fastify";
import cors from "@fastify/cors";
import { z } from "zod";
import type { Config } from "./config.js";
import { ErroApi, corpoErro } from "./erros.js";

export interface Deps {
  config: Config;
  /** Registra rotas de negócio; recebe a instância com hooks e handlers de erro já ativos. */
  registrarRotas?: (app: FastifyInstance) => void;
  logger?: boolean;
}

const ClienteIdSchema = z.string().uuid();

export async function buildApp(deps: Deps): Promise<FastifyInstance> {
  const app = Fastify({ logger: deps.logger ?? true });

  await app.register(cors, {
    origin: deps.config.corsOrigens,
    methods: ["GET", "POST", "DELETE", "OPTIONS"],
    allowedHeaders: ["Content-Type", "X-Cliente-Id"],
    exposedHeaders: ["Retry-After"],
  });

  // API-01: X-Cliente-Id UUID em toda rota /api/*, menos saúde, OPTIONS e rota inexistente (API-04).
  app.addHook("onRequest", async (req) => {
    if (req.method === "OPTIONS" || req.is404) return;
    const caminho = req.url.split("?")[0] ?? "";
    if (!caminho.startsWith("/api/") || caminho === "/api/saude") return;
    if (!ClienteIdSchema.safeParse(req.headers["x-cliente-id"]).success) {
      throw new ErroApi(400, "CLIENTE_ID_INVALIDO");
    }
  });

  app.setNotFoundHandler(async (_req, reply) => {
    return reply.code(404).send(corpoErro("NAO_ENCONTRADA"));
  });

  // API-02: todo erro sai no formato Erro, sem stack nem mensagem interna.
  app.setErrorHandler(async (err: Error & { statusCode?: number }, req, reply) => {
    if (err instanceof ErroApi) {
      return reply.code(err.status).headers(err.cabecalhos).send(corpoErro(err.codigo));
    }
    const status = err.statusCode;
    if (status !== undefined && status >= 400 && status < 500) {
      return reply.code(400).send(corpoErro("CORPO_INVALIDO"));
    }
    req.log.error({ err }, "erro inesperado");
    return reply.code(500).send(corpoErro("ERRO_INTERNO"));
  });

  // API-04: saúde sem cabeçalho.
  app.get("/api/saude", async () => ({ ok: true }));

  deps.registrarRotas?.(app);
  return app;
}
