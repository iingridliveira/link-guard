// Backend do e2e: mesma montagem do `backend/src/server.ts`, com duas trocas para ser determinístico
// e rodar em qualquer máquina: banco Postgres em memória (PGlite, limpo a cada execução) e LLM falso.
// Sobe pelo `webServer` do `playwright.config.ts`; não use em produção.
import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { fileURLToPath } from "node:url";
import { buildApp } from "../backend/src/app.js";
import { escolherAnalisador } from "../backend/src/agent/provedor.js";
import { carregarConfig } from "../backend/src/config.js";
import { criarRepositorio } from "../backend/src/db/repositorio.js";
import * as schema from "../backend/src/db/schema.js";
import { criarLimitador } from "../backend/src/limites.js";
import { registrarRotasAnalises } from "../backend/src/rotas/analises.js";

const env = { ...process.env, LLM_PROVIDER: "falso" };
const config = carregarConfig(env);

const pg = new PGlite();
const db = drizzle(pg, { schema });
await migrate(db, {
  migrationsFolder: fileURLToPath(new URL("../backend/drizzle", import.meta.url)),
});
const repo = criarRepositorio(db);

const app = await buildApp({
  config,
  registrarRotas: (a) =>
    registrarRotasAnalises(a, {
      repo,
      analisador: escolherAnalisador(env),
      timeoutMs: config.agentTimeoutMs,
      retencaoTextoDias: config.retencaoTextoDias,
      limitador: criarLimitador({
        // API-07 (10 por minuto por cliente) não está em teste aqui; o HI-02 cria 51 análises de um cliente.
        limitePorClienteMin: 1000,
        limitePorIpMin: config.limitePorIpMin,
        tetoDiario: config.tetoDiario,
        contarDoDia: (desde) => repo.contarDesde(desde),
      }),
    }),
});
app.addHook("onClose", () => pg.close());

await app.listen({ port: config.porta, host: config.host });
