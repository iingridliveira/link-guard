import { buildApp } from "./app.js";
import { AnalisadorFalso, AnalisadorIndisponivel } from "./agente/porta.js";
import { carregarConfig } from "./config.js";
import { criarBanco } from "./db/cliente.js";
import { criarRepositorio } from "./db/repositorio.js";
import { criarLimitador } from "./limites.js";
import { registrarRotasAnalises } from "./rotas/analises.js";

const config = carregarConfig();

const databaseUrl = process.env.DATABASE_URL;
if (!databaseUrl) {
  console.error("DATABASE_URL não definida.");
  process.exit(1);
}
const { db, encerrar } = criarBanco(databaseUrl);
const repo = criarRepositorio(db);

// Sem agente real até o S3: só o provedor "falso" analisa; qualquer outro responde 503 LLM_INDISPONIVEL.
const analisador =
  process.env.LLM_PROVIDER === "falso" ? new AnalisadorFalso() : new AnalisadorIndisponivel();

const app = await buildApp({
  config,
  registrarRotas: (a) =>
    registrarRotasAnalises(a, {
      repo,
      analisador,
      limitador: criarLimitador({
        limitePorIpMin: config.limitePorIpMin,
        tetoDiario: config.tetoDiario,
        contarDoDia: (desde) => repo.contarDesde(desde),
      }),
    }),
});
app.addHook("onClose", async () => {
  await encerrar();
});

try {
  await app.listen({ port: config.porta, host: config.host });
} catch (err) {
  app.log.error({ err }, "falha ao subir o servidor");
  process.exit(1);
}
