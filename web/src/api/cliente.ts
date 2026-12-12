import {
  ErroApi,
  MENSAGEM_GENERICA,
  MENSAGEM_SEM_CONEXAO,
  type Analise,
  type ApiAnalises,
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
      return (await resposta.json()) as Analise;
    },
  };
}
