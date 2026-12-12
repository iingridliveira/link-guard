import {
  ErroApi,
  MENSAGEM_GENERICA,
  MENSAGEM_SEM_CONEXAO,
  type Analise,
  type ApiAnalises,
  type Classificacao,
  type CorpoErro,
} from "./tipos";

const CHAVE_CLIENTE_ID = "link-guard:cliente-id";

/** HI-05: UUID gerado no navegador na primeira visita e guardado no localStorage. */
export function obterClienteId(): string {
  const salvo = localStorage.getItem(CHAVE_CLIENTE_ID);
  if (salvo) return salvo;
  const novo = crypto.randomUUID();
  localStorage.setItem(CHAVE_CLIENTE_ID, novo);
  return novo;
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

/** Confere o que a tela usa de `Analise`: um corpo fora do formato não pode derrubar o render. */
function ehAnalise(valor: unknown): valor is Analise {
  if (!ehObjeto(valor) || typeof valor.id !== "string" || !ehObjeto(valor.veredito)) return false;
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

export function criarApiHttp(baseUrl: string, fetchFn: typeof fetch = fetch): ApiAnalises {
  const base = baseUrl.replace(/\/+$/, "");
  return {
    async criarAnalise(texto, signal) {
      let resposta: Response;
      try {
        resposta = await fetchFn(`${base}/api/analises`, {
          method: "POST",
          headers: { "Content-Type": "application/json", "X-Cliente-Id": obterClienteId() },
          body: JSON.stringify({ texto }),
          signal,
        });
      } catch (err) {
        if (signal?.aborted) throw err;
        throw new ErroApi(0, "SEM_CONEXAO", MENSAGEM_SEM_CONEXAO);
      }
      if (!resposta.ok) throw await erroDaResposta(resposta);
      const corpo: unknown = await resposta.json().catch(() => null);
      if (!ehAnalise(corpo)) throw new ErroApi(500, "ERRO_INTERNO", MENSAGEM_GENERICA);
      return corpo;
    },
  };
}
