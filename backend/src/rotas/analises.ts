import type { FastifyInstance } from "fastify";
import { z } from "zod";
import type { Analisador, ResultadoAnalise } from "../agent/porta.js";
import type { Repositorio } from "../db/repositorio.js";
import { clienteIdDe } from "../app.js";
import { ErroApi } from "../erros.js";
import type { Limitador } from "../limites.js";

export const TEXTO_MAX = 5000;
export const TIMEOUT_ANALISE_MS = 20_000; // API-06

export interface DepsAnalises {
  repo: Repositorio;
  analisador: Analisador;
  timeoutMs?: number;
  /** API-07, API-10. Sem ele não há limite (só testes); o server.ts sempre passa. */
  limitador?: Limitador;
}

const CorpoSchema = z.object({ texto: z.string().min(1) });

// specs/api.md, tipos `Veredito` e `ToolCall`: a saída do analisador é confiada só depois de validada.
const ResultadoSchema = z.object({
  veredito: z.object({
    classificacao: z.enum(["dangerous", "suspicious", "safe", "inconclusive", "refused"]),
    confianca: z.number().min(0).max(1),
    marca_imitada: z.string().nullable(),
    motivos: z.array(z.string()).min(1).max(5),
    recomendacao: z.string(),
    sinais_de_manipulacao: z.boolean(),
  }),
  tokens_entrada: z.number().int().min(0),
  tokens_saida: z.number().int().min(0),
  custo_usd: z.number().min(0),
  latencia_ms: z.number().min(0),
  tool_calls: z.array(
    z.object({
      ordem: z.number().int(),
      tool: z.string(),
      argumentos: z.unknown(),
      resultado_resumo: z.string().refine((s) => Buffer.byteLength(s, "utf8") <= 2048),
      ok: z.boolean(),
      latencia_ms: z.number().min(0),
    }),
  ),
});
const IdSchema = z.uuid();
const URL_RE = /https?:\/\/[^\s<>"'`]+/gi;

/** API-05: URLs http(s) do texto, na ordem, sem pontuação final colada. */
export function extrairUrls(texto: string): string[] {
  return (texto.match(URL_RE) ?? [])
    .map((u) => u.replace(/[.,;:!?)\]}]+$/, ""))
    .filter((u) => {
      try {
        return new URL(u).hostname.length > 0;
      } catch {
        return false;
      }
    });
}

/** HI-04: qualquer falha ao falar com o banco vira 503 BANCO_INDISPONIVEL. */
async function comBanco<T>(fn: () => Promise<T>): Promise<T> {
  try {
    return await fn();
  } catch (err) {
    if (err instanceof ErroApi) throw err; // ex.: 429 do limitador
    throw new ErroApi(503, "BANCO_INDISPONIVEL");
  }
}

export function registrarRotasAnalises(app: FastifyInstance, deps: DepsAnalises): void {
  const { repo, analisador } = deps;
  const timeoutMs = deps.timeoutMs ?? TIMEOUT_ANALISE_MS;

  app.post("/api/analises", async (req, reply) => {
    const clienteId = clienteIdDe(req);
    const corpo = CorpoSchema.safeParse(req.body);
    if (!corpo.success) throw new ErroApi(400, "CORPO_INVALIDO");
    const texto = corpo.data.texto;
    if (texto.length > TEXTO_MAX) throw new ErroApi(400, "TEXTO_LONGO"); // AL-08
    const [url, ...outras] = extrairUrls(texto);
    if (url === undefined) throw new ErroApi(400, "SEM_LINK"); // AL-07

    // API-07, API-10: antes de chamar o LLM; só pedidos válidos gastam cota.
    const limitador = deps.limitador;
    if (limitador) await comBanco(() => limitador.verificar(clienteId, req.ip));

    // AG-15, API-06: erro do analisador ou mais de 20 s → 503 e nada gravado.
    const controle = new AbortController();
    let timer: NodeJS.Timeout | undefined;
    const limite = new Promise<never>((_, rejeitar) => {
      timer = setTimeout(() => {
        controle.abort();
        rejeitar(new Error("tempo esgotado"));
      }, timeoutMs);
    });
    let resultado: ResultadoAnalise;
    try {
      const bruto = await Promise.race([
        analisador.analisar({ texto, url, outrasUrls: outras.length, signal: controle.signal }),
        limite,
      ]);
      const valido = ResultadoSchema.safeParse(bruto);
      if (!valido.success) throw new Error("saída do analisador fora do contrato");
      resultado = valido.data;
    } catch {
      throw new ErroApi(503, "LLM_INDISPONIVEL");
    } finally {
      clearTimeout(timer);
    }

    const analise = await comBanco(() =>
      repo.criar(clienteId, {
        ...resultado,
        texto,
        url_analisada: url,
        outras_urls: outras.length,
      }),
    );
    // A resposta do POST é `Analise`, sem os tool calls.
    const semToolCalls: Partial<typeof analise> = { ...analise };
    delete semToolCalls.tool_calls;
    return reply.code(201).send(semToolCalls);
  });

  app.get("/api/analises", async (req) => {
    const clienteId = clienteIdDe(req);
    return { itens: await comBanco(() => repo.listar(clienteId)) };
  });

  app.get("/api/analises/:id", async (req) => {
    const clienteId = clienteIdDe(req);
    const id = IdSchema.safeParse((req.params as { id: string }).id);
    if (!id.success) throw new ErroApi(404, "NAO_ENCONTRADA");
    const analise = await comBanco(() => repo.buscar(clienteId, id.data));
    if (!analise) throw new ErroApi(404, "NAO_ENCONTRADA"); // API-03
    return analise;
  });

  app.delete("/api/analises/:id", async (req, reply) => {
    const clienteId = clienteIdDe(req);
    const id = IdSchema.safeParse((req.params as { id: string }).id);
    if (!id.success) throw new ErroApi(404, "NAO_ENCONTRADA");
    const apagou = await comBanco(() => repo.apagar(clienteId, id.data));
    if (!apagou) throw new ErroApi(404, "NAO_ENCONTRADA"); // API-03, HI-06
    return reply.code(204).send();
  });
}
