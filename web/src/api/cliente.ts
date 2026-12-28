import {
  ErroApi,
  MENSAGEM_DEMOROU,
  MENSAGEM_GENERICA,
  MENSAGEM_SEM_CONEXAO,
  type AlertaMural,
  type Analise,
  type AnaliseDetalhe,
  type ApiSite,
  type Classificacao,
  type CorpoErro,
  type PreviaMural,
  type PropostaMural,
  type ToolCall,
} from "./tipos";

const CHAVE_CLIENTE_ID = "link-guard:cliente-id";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
let clienteIdEmMemoria: string | null = null;

function lerSalvo(): string | null {
  try {
    return localStorage.getItem(CHAVE_CLIENTE_ID);
  } catch {
    return null; // localStorage bloqueado (modo privado, política do navegador)
  }
}

/**
 * HI-05: UUID gerado no navegador na primeira visita e guardado no localStorage.
 * Valor salvo que não é UUID é trocado (o backend responderia 400 CLIENTE_ID_INVALIDO para sempre).
 * Com o localStorage bloqueado, o id vive só na memória da aba.
 */
export function obterClienteId(): string {
  const salvo = lerSalvo();
  if (salvo !== null && UUID.test(salvo)) return salvo;
  const id =
    salvo === null && clienteIdEmMemoria !== null ? clienteIdEmMemoria : crypto.randomUUID();
  clienteIdEmMemoria = id;
  try {
    localStorage.setItem(CHAVE_CLIENTE_ID, id);
  } catch {
    // segue só com o id em memória
  }
  return id;
}

function ehCorpoErro(valor: unknown): valor is CorpoErro {
  if (typeof valor !== "object" || valor === null || !("erro" in valor)) return false;
  const erro: unknown = valor.erro;
  return (
    typeof erro === "object" &&
    erro !== null &&
    "codigo" in erro &&
    typeof erro.codigo === "string" &&
    "mensagem" in erro &&
    typeof erro.mensagem === "string"
  );
}

const CLASSIFICACOES: ReadonlySet<unknown> = new Set<Classificacao>([
  "dangerous",
  "suspicious",
  "safe",
  "inconclusive",
  "refused",
]);

function ehObjeto(valor: unknown): valor is Record<string, unknown> {
  return typeof valor === "object" && valor !== null;
}

function ehNumero(valor: unknown): valor is number {
  return typeof valor === "number" && Number.isFinite(valor);
}

/** Confere o que as telas usam de `Analise`: um corpo fora do formato não pode derrubar o render. */
function ehAnalise(valor: unknown): valor is Analise {
  if (!ehObjeto(valor) || typeof valor.id !== "string" || !ehObjeto(valor.veredito)) return false;
  if (typeof valor.url_analisada !== "string" || typeof valor.criada_em !== "string") return false;
  if (valor.texto !== null && typeof valor.texto !== "string") return false;
  const numeros = [
    valor.outras_urls,
    valor.latencia_ms,
    valor.tokens_entrada,
    valor.tokens_saida,
    valor.custo_usd,
  ];
  if (!numeros.every((n) => ehNumero(n) && n >= 0)) return false;
  const v = valor.veredito;
  return (
    CLASSIFICACOES.has(v.classificacao) &&
    typeof v.confianca === "number" &&
    (v.marca_imitada === null || typeof v.marca_imitada === "string") &&
    Array.isArray(v.motivos) &&
    v.motivos.every((m) => typeof m === "string") &&
    typeof v.recomendacao === "string" &&
    typeof v.sinais_de_manipulacao === "boolean"
  );
}

function ehToolCall(valor: unknown): valor is ToolCall {
  return (
    ehObjeto(valor) &&
    typeof valor.ordem === "number" &&
    typeof valor.tool === "string" &&
    "argumentos" in valor &&
    typeof valor.resultado_resumo === "string" &&
    typeof valor.ok === "boolean" &&
    typeof valor.latencia_ms === "number"
  );
}

function ehAnaliseDetalhe(valor: unknown): valor is AnaliseDetalhe {
  return (
    ehAnalise(valor) &&
    "tool_calls" in valor &&
    Array.isArray(valor.tool_calls) &&
    valor.tool_calls.every(ehToolCall)
  );
}

function ehListaDeAnalises(valor: unknown): valor is { itens: Analise[] } {
  return ehObjeto(valor) && Array.isArray(valor.itens) && valor.itens.every(ehAnalise);
}

function ehPrevia(valor: unknown): valor is PreviaMural {
  return (
    ehObjeto(valor) &&
    typeof valor.dominio === "string" &&
    (valor.marca === null || typeof valor.marca === "string") &&
    typeof valor.aviso === "string"
  );
}

function ehProposta(valor: unknown): valor is PropostaMural {
  return (
    ehObjeto(valor) &&
    typeof valor.proposta_id === "string" &&
    typeof valor.expira_em === "string" &&
    ehPrevia(valor.previa)
  );
}

function ehAlerta(valor: unknown): valor is AlertaMural {
  return ehPrevia(valor) && "publicada_em" in valor && typeof valor.publicada_em === "string";
}

function ehListaDoMural(valor: unknown): valor is { itens: AlertaMural[] } {
  return ehObjeto(valor) && Array.isArray(valor.itens) && valor.itens.every(ehAlerta);
}

function lerRetryAfter(valor: string | null): number | null {
  if (valor === null) return null;
  const segundos = Number(valor);
  return Number.isFinite(segundos) && segundos >= 0 ? Math.ceil(segundos) : null;
}

async function erroDaResposta(resposta: Response): Promise<ErroApi> {
  const corpo: unknown = await resposta.json().catch(() => null);
  const retryAfter = lerRetryAfter(resposta.headers.get("Retry-After"));
  if (ehCorpoErro(corpo)) {
    return new ErroApi(resposta.status, corpo.erro.codigo, corpo.erro.mensagem, retryAfter);
  }
  return new ErroApi(resposta.status, "ERRO_INTERNO", MENSAGEM_GENERICA, retryAfter);
}

/**
 * Teto da espera por uma análise. A API corta em 20 s (API-06), mas o Render gratuito hiberna e leva
 * cerca de 1 min para acordar: um teto menor derrubaria a primeira análise do dia.
 */
export const TEMPO_LIMITE_ANALISE_MS = 90_000;

const ERRO_DE_FORMATO = () => new ErroApi(500, "ERRO_INTERNO", MENSAGEM_GENERICA);

export function criarApiHttp(baseUrl: string, fetchFn: typeof fetch = fetch): ApiSite {
  const base = baseUrl.replace(/\/+$/, "");

  /**
   * Faz a requisição com o X-Cliente-Id e traduz rede e 4xx/5xx em ErroApi (API-02, API-08).
   * `publica`: rota que dispensa o cabeçalho (API-04, `GET /api/mural`); o id não vai junto.
   */
  async function requisitar(
    caminho: string,
    init: { method: "GET" | "POST" | "DELETE"; body?: string; publica?: boolean },
    signal?: AbortSignal,
  ): Promise<Response> {
    const { publica = false, ...pedido } = init;
    const headers: Record<string, string> = publica ? {} : { "X-Cliente-Id": obterClienteId() };
    if (init.body !== undefined) headers["Content-Type"] = "application/json";
    let resposta: Response;
    try {
      resposta = await fetchFn(`${base}${caminho}`, { ...pedido, headers, signal });
    } catch (err) {
      if (signal?.aborted) throw err;
      throw new ErroApi(0, "SEM_CONEXAO", MENSAGEM_SEM_CONEXAO);
    }
    if (!resposta.ok) throw await erroDaResposta(resposta);
    return resposta;
  }

  async function lerJson<T>(resposta: Response, guarda: (v: unknown) => v is T): Promise<T> {
    const corpo: unknown = await resposta.json().catch(() => null);
    if (!guarda(corpo)) throw ERRO_DE_FORMATO();
    return corpo;
  }

  const caminhoDa = (id: string) => `/api/analises/${encodeURIComponent(id)}`;

  return {
    async criarAnalise(texto, signal) {
      // Sem AbortSignal.any: navegadores de celular mais antigos não têm.
      const prazo = new AbortController();
      let demorou = false;
      const cancelar = () => prazo.abort(signal?.reason);
      if (signal?.aborted) cancelar();
      signal?.addEventListener("abort", cancelar, { once: true });
      const timer = setTimeout(() => {
        demorou = true;
        prazo.abort();
      }, TEMPO_LIMITE_ANALISE_MS);
      try {
        const r = await requisitar(
          "/api/analises",
          { method: "POST", body: JSON.stringify({ texto }) },
          prazo.signal,
        );
        return await lerJson(r, ehAnalise);
      } catch (err) {
        if (signal?.aborted) throw err;
        // Código do cliente, fora de podeTentarDeNovo: o servidor pode ter gravado a análise, e reenviar
        // a duplicaria.
        if (demorou) throw new ErroApi(0, "DEMOROU", MENSAGEM_DEMOROU);
        throw err;
      } finally {
        clearTimeout(timer);
        signal?.removeEventListener("abort", cancelar);
      }
    },
    async listarAnalises(signal) {
      const r = await requisitar("/api/analises", { method: "GET" }, signal);
      return (await lerJson(r, ehListaDeAnalises)).itens;
    },
    async obterAnalise(id, signal) {
      const r = await requisitar(caminhoDa(id), { method: "GET" }, signal);
      return lerJson(r, ehAnaliseDetalhe);
    },
    async apagarAnalise(id, signal) {
      await requisitar(caminhoDa(id), { method: "DELETE" }, signal);
    },
    async criarProposta(analiseId, signal) {
      const r = await requisitar(
        "/api/mural/propostas",
        { method: "POST", body: JSON.stringify({ analise_id: analiseId }) },
        signal,
      );
      return lerJson(r, ehProposta);
    },
    async publicarNoMural(propostaId, signal) {
      const r = await requisitar(
        "/api/mural/publicacoes",
        { method: "POST", body: JSON.stringify({ proposta_id: propostaId, confirmado: true }) },
        signal,
      );
      return lerJson(r, ehAlerta);
    },
    async listarMural(signal) {
      const r = await requisitar("/api/mural", { method: "GET", publica: true }, signal);
      return (await lerJson(r, ehListaDoMural)).itens;
    },
  };
}
