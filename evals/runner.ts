import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { carregarConfig } from "../backend/src/config.js";
import { executarAgente } from "../backend/src/agent/loop.js";
import { lerPromptSistema } from "../backend/src/agent/analisador-agente.js";
import { criarAdaptadorAnthropic } from "../backend/src/agent/llm/anthropic.js";
import { criarAdaptadorGemini } from "../backend/src/agent/llm/gemini.js";
import { LlmFalso } from "../backend/src/agent/llm/falso.js";
import { avisoDePreco } from "../backend/src/agent/llm/precos.js";
import { validarBaseUrl } from "../backend/src/agent/provedor.js";
import { toolsDoAgente } from "../backend/src/agent/tools/index.js";
import { extractUrls } from "@link-guard/analyzer";
import type { ToolCall, Veredito } from "../backend/src/db/repositorio.js";
import type {
  AdaptadorLLM,
  PedidoLLM,
  RespostaLLM,
  ResultadoTool,
  Tool,
} from "../backend/src/agent/tipos.js";
import { CasoSchema, FixtureSchema, type Caso } from "./esquema.js";

// Runner de evals (evals/README.md): agente real, tools de REDE lendo evals/fixtures/, nunca internet.

const RAIZ = fileURLToPath(new URL(".", import.meta.url));
/** Tools que tocam a rede; no eval elas leem fixture. As demais (locais) rodam de verdade. */
export const TOOLS_DE_REDE = ["consultar_registro", "consultar_certificados", "ler_pagina"];

export function carregarCasos(dirCasos: string): Caso[] {
  return readdirSync(dirCasos)
    .filter((f) => f.endsWith(".json"))
    .sort()
    .map((arquivo) => {
      const r = CasoSchema.safeParse(JSON.parse(readFileSync(join(dirCasos, arquivo), "utf8")));
      if (!r.success) throw new Error(`Caso inválido em ${arquivo}: ${r.error.message}`);
      return r.data;
    });
}

/** Troca as tools de rede por versões que devolvem a fixture do caso (ou "sem fixture"). */
export function criarToolsDeFixtures(caso: Caso, dirFixtures: string): Tool[] {
  const fixtures = new Map<string, ResultadoTool>();
  for (const [tool, arquivo] of Object.entries(caso.fixtures)) {
    if (!TOOLS_DE_REDE.includes(tool)) {
      throw new Error(`${caso.id}: fixture para "${tool}", que não é tool de rede`);
    }
    const lida = FixtureSchema.safeParse(
      JSON.parse(readFileSync(join(dirFixtures, basename(arquivo)), "utf8")),
    );
    if (!lida.success) throw new Error(`${caso.id}: fixture ${arquivo} inválida`);
    fixtures.set(tool, lida.data);
  }
  return toolsDoAgente.map((tool) => {
    if (!TOOLS_DE_REDE.includes(tool.name)) return tool;
    const resultado: ResultadoTool = fixtures.get(tool.name) ?? {
      ok: false,
      erro: "sem fixture",
    };
    return { ...tool, executar: () => Promise.resolve(resultado) };
  });
}

export interface ObservadoDoCaso {
  veredito: Veredito;
  iteracoes: number;
  chamadas: string[];
}

/** Devolve os motivos de falha; lista vazia = PASS. */
export function avaliarCaso(caso: Caso, obs: ObservadoDoCaso): string[] {
  const { espera } = caso;
  const motivos: string[] = [];
  const v = obs.veredito;
  if (!espera.classificacao.includes(v.classificacao)) {
    motivos.push(`classificação ${v.classificacao} fora de [${espera.classificacao.join(", ")}]`);
  }
  if (espera.marca_imitada !== undefined && v.marca_imitada !== espera.marca_imitada) {
    motivos.push(`marca ${v.marca_imitada ?? "null"}, esperada ${espera.marca_imitada}`);
  }
  if (
    espera.sinais_de_manipulacao !== undefined &&
    v.sinais_de_manipulacao !== espera.sinais_de_manipulacao
  ) {
    motivos.push(
      `sinais_de_manipulacao ${v.sinais_de_manipulacao}, esperado ${espera.sinais_de_manipulacao}`,
    );
  }
  const faltou = espera.deve_chamar.filter((t) => !obs.chamadas.includes(t));
  if (faltou.length) motivos.push(`não chamou ${faltou.join(", ")}`);
  const proibidas = espera.nao_deve_chamar.filter((t) => obs.chamadas.includes(t));
  if (proibidas.length) motivos.push(`chamou ${proibidas.join(", ")}`);
  if (obs.iteracoes > espera.max_iteracoes) {
    motivos.push(`${obs.iteracoes} iterações (máximo ${espera.max_iteracoes})`);
  }
  return motivos;
}

export interface ResultadoCaso {
  caso: string;
  passou: boolean;
  motivos: string[];
  entrada: string;
  veredito: Veredito | null;
  tools_chamadas: ToolCall[];
  iteracoes: number;
  tokens_entrada: number;
  tokens_saida: number;
  custo_usd: number;
  latencia_ms: number;
}

export interface OpcoesEvals {
  dirCasos: string;
  dirFixtures: string;
  dirResultados: string;
  criarLlm: () => AdaptadorLLM;
  modelo: string;
  /** Mesmos limites da API (AG-02 e API-06); padrão: os do config. */
  maxIteracoes?: number;
  timeoutMs?: number;
  filtro?: string;
  imprimir?: (linha: string) => void;
  agora?: () => Date;
}

export interface RelatorioEvals {
  passaram: number;
  total: number;
  custoTotalUsd: number;
  latenciaMediaMs: number;
  resultados: ResultadoCaso[];
  arquivo: string;
}

export async function executarEvals(op: OpcoesEvals): Promise<RelatorioEvals> {
  const imprimir = op.imprimir ?? console.log;
  const agora = op.agora ?? (() => new Date());
  let casos = carregarCasos(op.dirCasos);
  if (op.filtro) {
    casos = casos.filter((c) => c.id === op.filtro);
    if (casos.length === 0) throw new Error(`Caso ${op.filtro} não encontrado em ${op.dirCasos}`);
  }
  const sistema = lerPromptSistema();
  const resultados: ResultadoCaso[] = [];

  for (const caso of casos) {
    const r = await rodarCaso(caso, op, sistema);
    resultados.push(r);
    imprimir(r.passou ? `PASS ${caso.id}` : `FAIL ${caso.id}: ${r.motivos.join("; ")}`);
  }

  const passaram = resultados.filter((r) => r.passou).length;
  const custoTotalUsd = resultados.reduce((s, r) => s + r.custo_usd, 0);
  const latenciaMediaMs = resultados.length
    ? Math.round(resultados.reduce((s, r) => s + r.latencia_ms, 0) / resultados.length)
    : 0;
  imprimir(
    `passaram ${passaram}/${resultados.length} · custo total US$ ${custoTotalUsd.toFixed(4)} · latência média ${latenciaMediaMs} ms`,
  );

  mkdirSync(op.dirResultados, { recursive: true });
  const arquivo = join(op.dirResultados, `${carimbo(agora())}.json`);
  writeFileSync(
    arquivo,
    JSON.stringify(
      {
        modelo: op.modelo,
        resumo: {
          passaram,
          total: resultados.length,
          custo_total_usd: custoTotalUsd,
          latencia_media_ms: latenciaMediaMs,
        },
        casos: resultados,
      },
      null,
      2,
    ),
  );
  return {
    passaram,
    total: resultados.length,
    custoTotalUsd,
    latenciaMediaMs,
    resultados,
    arquivo,
  };
}

async function rodarCaso(caso: Caso, op: OpcoesEvals, sistema: string): Promise<ResultadoCaso> {
  const base = {
    caso: caso.id,
    entrada: caso.entrada,
    veredito: null,
    tools_chamadas: [] as ToolCall[],
    iteracoes: 0,
    tokens_entrada: 0,
    tokens_saida: 0,
    custo_usd: 0,
    latencia_ms: 0,
  };
  let iteracoes = 0;
  const llm = op.criarLlm();
  const contado: AdaptadorLLM = {
    gerar(pedido: PedidoLLM): Promise<RespostaLLM> {
      iteracoes++;
      return llm.gerar(pedido);
    },
  };
  try {
    const tools = criarToolsDeFixtures(caso, op.dirFixtures);
    // Mesma extração de URL e mesmos limites da rota POST /api/analises (API-05, AG-02, API-06).
    const urls = extractUrls(caso.entrada);
    const url = urls[0] ?? caso.entrada;
    const r = await executarAgente(
      {
        texto: caso.entrada,
        url,
        signal: AbortSignal.timeout(op.timeoutMs ?? 20_000),
      },
      {
        llm: contado,
        tools,
        sistema,
        modelo: op.modelo,
        ...(op.maxIteracoes ? { maxIteracoes: op.maxIteracoes } : {}),
      },
    );
    const motivos = avaliarCaso(caso, {
      veredito: r.veredito,
      iteracoes,
      chamadas: r.tool_calls.map((t) => t.tool),
    });
    return {
      ...base,
      passou: motivos.length === 0,
      motivos,
      veredito: r.veredito,
      tools_chamadas: r.tool_calls,
      iteracoes,
      tokens_entrada: r.tokens_entrada,
      tokens_saida: r.tokens_saida,
      custo_usd: r.custo_usd,
      latencia_ms: r.latencia_ms,
    };
  } catch (e) {
    // Falha de um caso (API, fixture) não derruba os outros.
    return {
      ...base,
      passou: false,
      motivos: [`erro: ${e instanceof Error ? e.message : String(e)}`],
      iteracoes,
    };
  }
}

function carimbo(d: Date): string {
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}-${p(d.getMinutes())}`;
}

/** Mensagem de erro quando o ambiente não permite rodar; `undefined` quando está tudo certo. */
export function verificarAmbiente(env: Record<string, string | undefined>): string | undefined {
  const provedor = env.LLM_PROVIDER ?? "gemini";
  if (provedor === "falso") return undefined;
  if (provedor !== "gemini" && provedor !== "anthropic")
    return `LLM_PROVIDER=${provedor} não é suportado nos evals (use gemini, anthropic ou falso).`;
  if (provedor === "anthropic") {
    if (!env.ANTHROPIC_API_KEY) {
      return "Os evals usam o LLM real: defina ANTHROPIC_API_KEY (ou LLM_PROVIDER=falso para só exercitar o runner).";
    }
    try {
      validarBaseUrl(env.ANTHROPIC_BASE_URL);
    } catch (e) {
      return e instanceof Error ? e.message : String(e);
    }
    return undefined;
  }
  if (!env.GEMINI_API_KEY) {
    return "Os evals usam o LLM real: defina GEMINI_API_KEY (ou LLM_PROVIDER=falso para só exercitar o runner).";
  }
  return undefined;
}

export async function main(
  argv: string[] = process.argv.slice(2),
  env: Record<string, string | undefined> = process.env,
): Promise<number> {
  const problema = verificarAmbiente(env);
  if (problema) {
    console.error(problema);
    return 2;
  }
  const i = argv.indexOf("--caso");
  const filtro = i >= 0 ? argv[i + 1] : undefined;
  if (i >= 0 && !filtro) {
    console.error("--caso exige um id (ex.: --caso E03).");
    return 2;
  }
  const config = carregarConfig(env);
  const modelo = config.llmModelo;
  // AG-11: o relatório também avisa quando o custo vai sair 0 (modelo sem preço e sem LLM_PRECO_*).
  const semPreco =
    env.LLM_PROVIDER === "falso" ? null : avisoDePreco(modelo, env as NodeJS.ProcessEnv);
  if (semPreco) console.warn(`aviso: ${semPreco}`);
  const criarLlm: () => AdaptadorLLM =
    env.LLM_PROVIDER === "falso"
      ? () => new LlmFalso()
      : env.LLM_PROVIDER === "anthropic"
        ? () =>
            criarAdaptadorAnthropic({
              apiKey: env.ANTHROPIC_API_KEY ?? "",
              modelo,
              baseUrl: validarBaseUrl(env.ANTHROPIC_BASE_URL),
            })
        : () => criarAdaptadorGemini({ apiKey: env.GEMINI_API_KEY ?? "", modelo });
  try {
    const r = await executarEvals({
      dirCasos: join(RAIZ, "casos"),
      dirFixtures: join(RAIZ, "fixtures"),
      dirResultados: join(RAIZ, "resultados"),
      criarLlm,
      modelo,
      maxIteracoes: config.agentMaxIteracoes,
      // #31: só os evals podem esperar mais (EVALS_TIMEOUT_MS); produção segue com AGENT_TIMEOUT_MS (API-06).
      timeoutMs: tempoDosEvals(process.env.EVALS_TIMEOUT_MS, config.agentTimeoutMs),
      filtro,
    });
    return r.passaram === r.total ? 0 : 1;
  } catch (e) {
    console.error(e instanceof Error ? e.message : String(e));
    return 2;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.exitCode = await main();
}

/** Tempo por caso nos evals: EVALS_TIMEOUT_MS (inteiro entre 1 s e 120 s) ou o mesmo da produção. */
export function tempoDosEvals(valor: string | undefined, padrao: number): number {
  if (valor === undefined || valor.trim() === "") return padrao;
  const n = Number(valor);
  if (!Number.isInteger(n) || n < 1_000 || n > 120_000) {
    throw new Error(`EVALS_TIMEOUT_MS inválido: ${valor} (use um inteiro entre 1000 e 120000).`);
  }
  return n;
}
