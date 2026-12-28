import { extractUrls } from "@link-guard/analyzer";
import type { FastifyBaseLogger, FastifyInstance, FastifyReply } from "fastify";
import { z } from "zod";
import { AnalisadorIndisponivel, type Analisador, type ResultadoAnalise } from "../agent/porta.js";
import { VereditoSchema } from "../agent/tools/registrar_veredito.js";
import { comBanco } from "../db/com-banco.js";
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
  /** API-11: análises mais velhas que isso saem com `texto: null` mesmo antes da limpeza rodar. Padrão 30. */
  retencaoTextoDias?: number;
  /** Relógio injetável (ms desde a época). */
  agora?: () => number;
}

const RETENCAO_PADRAO_DIAS = 30;

// NUL (\u0000) o Postgres não aceita em text: recusa aqui, antes do analisador.
const CorpoSchema = z.object({
  texto: z
    .string()
    .min(1)
    .refine((t) => !t.includes("\u0000")),
});

// Postgres recusa NUL em `text` e `jsonb`; a saída do analisador pode trazer
// conteúdo de páginas externas não confiáveis (AG-07), então o NUL é removido antes de validar e gravar.
function semNul(v: unknown): unknown {
  if (typeof v === "string") return v.replaceAll("\u0000", "");
  if (Array.isArray(v)) return v.map(semNul);
  if (v && typeof v === "object") {
    return Object.fromEntries(
      Object.entries(v).map(([k, x]) => [k.replaceAll("\u0000", ""), semNul(x)]),
    );
  }
  return v;
}

// specs/api.md, tipos `Veredito` e `ToolCall`: a saída do analisador é confiada só depois de validada.
const ResultadoSchema = z.object({
  veredito: VereditoSchema,
  tokens_entrada: z.number().int().min(0),
  tokens_saida: z.number().int().min(0),
  custo_usd: z.number().min(0),
  latencia_ms: z.number().int().min(0),
  tool_calls: z.array(
    z.object({
      ordem: z.number().int(),
      tool: z.string().max(100),
      argumentos: z
        .unknown()
        .refine((v) => (JSON.stringify(v) ?? "").length <= 2048, "argumentos acima de 2 KB"),
      resultado_resumo: z.string().refine((s) => Buffer.byteLength(s, "utf8") <= 2048),
      ok: z.boolean(),
      latencia_ms: z.number().int().min(0),
    }),
  ),
});
const IdSchema = z.uuid();

/**
 * Espera `reserva` por até `ms`. Se ela chegar depois, é devolvida na hora: ninguém mais vai usá-la, e
 * presa ela contaria no teto diário para sempre.
 */
async function dentroDoPrazo(
  log: FastifyBaseLogger,
  reserva: Promise<() => void>,
  ms: number,
): Promise<() => void> {
  let timer: NodeJS.Timeout | undefined;
  let desistiu = false;
  void reserva.then(
    (liberar) => {
      if (desistiu) liberar();
    },
    () => {},
  );
  const limite = new Promise<never>((_, rejeitar) => {
    timer = setTimeout(() => {
      desistiu = true;
      log.warn({ etapa: "limite_diario" }, "pedido passou do prazo antes da análise");
      rejeitar(new ErroApi(503, "LLM_INDISPONIVEL")); // API-06: o pedido passou do prazo
    }, ms);
  });
  try {
    return await Promise.race([reserva, limite]);
  } finally {
    clearTimeout(timer);
  }
}

export function registrarRotasAnalises(app: FastifyInstance, deps: DepsAnalises): void {
  const { repo, analisador } = deps;
  const timeoutMs = deps.timeoutMs ?? TIMEOUT_ANALISE_MS;
  const prazoMs = (deps.retencaoTextoDias ?? RETENCAO_PADRAO_DIAS) * 24 * 3600 * 1000;
  const agoraFn = deps.agora ?? Date.now;
  const comPrazo = <T extends { texto: string | null; criada_em: string }>(a: T): T =>
    new Date(a.criada_em).getTime() < agoraFn() - prazoMs ? { ...a, texto: null } : a;

  app.post("/api/analises", async (req, reply) => {
    // API-06: o prazo é do pedido inteiro; a consulta ao limite diário já conta.
    const fim = performance.now() + timeoutMs;
    const clienteId = clienteIdDe(req);
    const corpo = CorpoSchema.safeParse(req.body);
    if (!corpo.success) throw new ErroApi(400, "CORPO_INVALIDO");
    const texto = corpo.data.texto;
    if ([...texto].length > TEXTO_MAX) throw new ErroApi(400, "TEXTO_LONGO"); // AL-08
    const [url, ...outras] = extractUrls(texto);
    if (url === undefined) throw new ErroApi(400, "SEM_LINK"); // AL-07

    // API-07, API-10: antes de chamar o LLM; só pedidos válidos gastam cota.
    const limitador = deps.limitador;
    const liberar = limitador
      ? await comBanco(req.log, "verificar_limite", () =>
          dentroDoPrazo(req.log, limitador.verificar(clienteId, req.ip), timeoutMs),
        )
      : () => {};
    try {
      return await analisar(reply, clienteId, texto, url, outras.length, fim);
    } finally {
      liberar(); // solta a reserva do teto diário, com ou sem erro
    }
  });

  async function analisar(
    reply: FastifyReply,
    clienteId: string,
    texto: string,
    url: string,
    outrasUrls: number,
    fim: number,
  ) {
    // AG-15, API-06: erro do analisador ou mais de 20 s → 503 e nada gravado.
    const controle = new AbortController();
    let timer: NodeJS.Timeout | undefined;
    const limite = new Promise<never>((_, rejeitar) => {
      timer = setTimeout(
        () => {
          controle.abort();
          rejeitar(new Error("tempo esgotado"));
        },
        Math.max(0, fim - performance.now()),
      );
    });
    let resultado: ResultadoAnalise;
    let etapa: "analisador" | "validacao_resultado" = "analisador";
    try {
      const bruto = await Promise.race([
        analisador.analisar({ texto, url, outrasUrls, signal: controle.signal }),
        limite,
      ]);
      etapa = "validacao_resultado";
      const valido = ResultadoSchema.safeParse(semNul(bruto));
      if (!valido.success) throw new Error("saída do analisador fora do contrato");
      resultado = valido.data;
    } catch (falha) {
      // Não logar o erro bruto: o SDK pode incluir cabeçalhos e dados da análise.
      const status =
        falha instanceof Error
          ? Object.getOwnPropertyDescriptor(falha, "status")?.value
          : undefined;
      const statusProvedor =
        etapa === "analisador" &&
        typeof status === "number" &&
        Number.isInteger(status) &&
        status >= 400 &&
        status <= 599
          ? status
          : undefined;
      reply.log.warn(
        {
          etapa: controle.signal.aborted
            ? "timeout"
            : analisador instanceof AnalisadorIndisponivel
              ? "provedor_nao_configurado"
              : etapa,
          statusProvedor,
        },
        "falha na análise de IA",
      );
      throw new ErroApi(503, "LLM_INDISPONIVEL");
    } finally {
      clearTimeout(timer);
    }

    const analise = await comBanco(reply.log, "criar_analise", () =>
      repo.criar(clienteId, {
        ...resultado,
        texto,
        url_analisada: url,
        outras_urls: outrasUrls,
      }),
    );
    // A resposta do POST é `Analise`, sem os tool calls.
    const semToolCalls: Partial<typeof analise> = { ...analise };
    delete semToolCalls.tool_calls;
    return reply.code(201).send(semToolCalls);
  }

  app.get("/api/analises", async (req) => {
    const clienteId = clienteIdDe(req);
    return {
      itens: (await comBanco(req.log, "listar_analises", () => repo.listar(clienteId))).map(
        comPrazo,
      ),
    };
  });

  app.get("/api/analises/:id", async (req) => {
    const clienteId = clienteIdDe(req);
    const id = IdSchema.safeParse((req.params as { id: string }).id);
    if (!id.success) throw new ErroApi(404, "NAO_ENCONTRADA");
    const analise = await comBanco(req.log, "buscar_analise", () =>
      repo.buscar(clienteId, id.data),
    );
    if (!analise) throw new ErroApi(404, "NAO_ENCONTRADA"); // API-03
    return comPrazo(analise);
  });

  app.delete("/api/analises/:id", async (req, reply) => {
    const clienteId = clienteIdDe(req);
    const id = IdSchema.safeParse((req.params as { id: string }).id);
    if (!id.success) throw new ErroApi(404, "NAO_ENCONTRADA");
    const apagou = await comBanco(req.log, "apagar_analise", () => repo.apagar(clienteId, id.data));
    if (!apagou) throw new ErroApi(404, "NAO_ENCONTRADA"); // API-03, HI-06
    return reply.code(204).send();
  });
}
