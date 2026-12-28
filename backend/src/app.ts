import Fastify, { type FastifyInstance } from "fastify";
import cors from "@fastify/cors";
import { z } from "zod";
import type { Config } from "./config.js";
import { ErroApi, corpoErro } from "./erros.js";

export interface Deps {
  config: Config;
  /** Registra rotas de negócio; recebe a instância com hooks e handlers de erro já ativos. */
  registrarRotas?: (app: FastifyInstance) => void;
  /** S7b: só é chamado com `config.muralHabilitado`; desligado, as rotas /api/mural* não existem. */
  registrarRotasMural?: (app: FastifyInstance) => void;
  logger?: boolean;
}

const ClienteIdSchema = z.uuid();
export const BODY_LIMIT_BYTES = 64 * 1024;

/** API-01: valida o X-Cliente-Id; os handlers usam isto em vez de assumir o tipo do cabeçalho. */
export function clienteIdDe(req: { headers: Record<string, unknown> }): string {
  const r = ClienteIdSchema.safeParse(req.headers["x-cliente-id"]);
  if (!r.success) throw new ErroApi(400, "CLIENTE_ID_INVALIDO");
  return r.data;
}

export async function buildApp(deps: Deps): Promise<FastifyInstance> {
  // 0 = desligado: X-Forwarded-For ignorado. N = confia em N saltos (mesma semântica do número no proxy-addr).
  const saltos = deps.config.trustProxy;
  const app = Fastify({
    logger: deps.logger ?? true,
    bodyLimit: BODY_LIMIT_BYTES,
    trustProxy: saltos > 0 ? (_endereco: string, i: number) => i < saltos : false,
  });

  await app.register(cors, {
    origin: deps.config.corsOrigens,
    methods: ["GET", "POST", "DELETE", "OPTIONS"],
    allowedHeaders: ["Content-Type", "X-Cliente-Id"],
    exposedHeaders: ["Retry-After"],
  });

  // API-01: X-Cliente-Id UUID em toda rota /api/*, menos saúde, OPTIONS e rota inexistente (API-04).
  app.addHook("onRequest", async (req) => {
    if (req.method === "OPTIONS" || req.is404) return;
    // Usa o padrão da rota já resolvida, não a URL crua (que pode vir codificada: /%61pi/...).
    const rota = req.routeOptions.url ?? "";
    if (!rota.startsWith("/api/") || rota === "/api/saude") return;
    // S7b (MU-04): a listagem pública do mural é a única exceção, por método + padrão da rota.
    if (req.method === "GET" && rota === "/api/mural") return;
    clienteIdDe(req);
  });

  // Vale também para os erros. As análises são da pessoa: nada de cache no navegador nem em proxy.
  app.addHook("onSend", async (req, reply) => {
    reply.header("X-Content-Type-Options", "nosniff");
    if (req.routeOptions.url?.startsWith("/api/analises")) {
      reply.header("Cache-Control", "private, no-store");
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
    if (status === 413) {
      return reply.code(400).send(corpoErro("TEXTO_LONGO")); // AL-08
    }
    if (status !== undefined && status >= 400 && status < 500) {
      return reply.code(400).send(corpoErro("CORPO_INVALIDO"));
    }
    req.log.error({ err }, "erro inesperado");
    return reply.code(500).send(corpoErro("ERRO_INTERNO"));
  });

  // API-04: saúde sem cabeçalho.
  app.get("/api/saude", async () => ({ ok: true }));

  deps.registrarRotas?.(app);
  if (deps.config.muralHabilitado) deps.registrarRotasMural?.(app);
  return app;
}
