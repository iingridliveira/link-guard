import { buildApp } from "./app.js";
import { escolherAnalisador } from "./agent/provedor.js";
import { avisoDePreco } from "./agent/llm/precos.js";
import { carregarConfig } from "./config.js";
import { criarBanco } from "./db/cliente.js";
import { criarRepositorio } from "./db/repositorio.js";
import { criarLimitador } from "./limites.js";
import { agendarRetencao, aplicarRetencao } from "./retencao.js";
import { registrarRotasAnalises } from "./rotas/analises.js";
import { criarRepositorioMural } from "./db/mural.js";
import { AVISOS_FIXOS, NOMES_MARCAS } from "./mural-conteudo.js";
import { registrarRotasMural } from "./rotas/mural.js";

const config = carregarConfig();

const databaseUrl = process.env.DATABASE_URL;
if (!databaseUrl) {
  console.error("DATABASE_URL não definida.");
  process.exit(1);
}
const { db, encerrar } = criarBanco(databaseUrl);
const repo = criarRepositorio(db);

let analisador;
try {
  analisador = escolherAnalisador();
} catch (err) {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
}

const app = await buildApp({
  config,
  registrarRotas: (a) =>
    registrarRotasAnalises(a, {
      repo,
      analisador,
      timeoutMs: config.agentTimeoutMs,
      retencaoTextoDias: config.retencaoTextoDias,
      limitador: criarLimitador({
        limitePorIpMin: config.limitePorIpMin,
        tetoDiario: config.tetoDiario,
        contarDoDia: (desde) => repo.contarDesde(desde),
      }),
    }),
  registrarRotasMural: (a) =>
    registrarRotasMural(a, {
      repo,
      mural: criarRepositorioMural(db, {
        marcasPermitidas: NOMES_MARCAS,
        avisosPermitidos: AVISOS_FIXOS,
      }),
      limitePorIpMin: config.limitePorIpMin,
    }),
});
// AG-11: avisa na subida se o custo das análises vai sair 0 (modelo fora da tabela e sem LLM_PRECO_*).
const semPreco = process.env.LLM_PROVIDER === "falso" ? null : avisoDePreco(config.llmModelo);
if (semPreco) app.log.warn(semPreco);
const retencao = config.retencaoAgendada
  ? agendarRetencao(() => aplicarRetencao(db, { dias: config.retencaoTextoDias }), {
      aoFalhar: (err) => app.log.error({ err }, "falha na limpeza de retenção"),
    })
  : undefined;
app.addHook("onClose", async () => {
  retencao?.parar();
  await encerrar();
});

try {
  await app.listen({ port: config.porta, host: config.host });
} catch (err) {
  app.log.error({ err }, "falha ao subir o servidor");
  process.exit(1);
}
