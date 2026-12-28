/**
 * Cliente do backend para o botão "Analisar com IA" (specs/api.md). Roda só no service worker (ADR-0003).
 * Só usa `POST /api/analises`; a chave do LLM fica no backend (ADR-0001), nada de segredo aqui.
 * Os tipos repetem só a parte do contrato que o popup mostra.
 */

export type Classificacao = "dangerous" | "suspicious" | "safe" | "inconclusive" | "refused";

export interface Veredito {
  classificacao: Classificacao;
  confianca: number;
  marca_imitada: string | null;
  motivos: string[];
  recomendacao: string;
  sinais_de_manipulacao: boolean;
}

export interface Analise {
  id: string;
  url_analisada: string;
  veredito: Veredito;
}

export interface ClienteIa {
  analisarLink(url: string, signal?: AbortSignal): Promise<Analise>;
}

/** Erro da API (corpo `Erro`) ou de rede (`SEM_CONEXAO`, status 0, gerado só no cliente). */
export class ErroApi extends Error {
  constructor(
    readonly status: number,
    readonly codigo: string,
    readonly mensagem: string,
    readonly retryAfterSegundos: number | null = null,
  ) {
    super(mensagem);
    this.name = "ErroApi";
  }
}

// API-08: só estes códigos oferecem "Tentar de novo".
const CODIGOS_COM_NOVA_TENTATIVA = new Set([
  "BANCO_INDISPONIVEL",
  "LLM_INDISPONIVEL",
  "LIMITE_EXCEDIDO",
  "SEM_CONEXAO",
]);

export function podeTentarDeNovo(codigo: string): boolean {
  return CODIGOS_COM_NOVA_TENTATIVA.has(codigo);
}

export const MENSAGEM_GENERICA = "Algo deu errado do nosso lado. Tente de novo em instantes.";
export const MENSAGEM_SEM_CONEXAO =
  "Não conseguimos falar com o servidor. Confira sua internet e tente de novo.";

const CHAVE_CLIENTE_ID = "link-guard:cliente-id";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Onde o id fica guardado: `chrome.storage.local` no service worker (ADR-0003). */
export interface ArmazenamentoChaves {
  get(chave: string): Promise<string | undefined>;
  set(chave: string, valor: string): Promise<void>;
}

/**
 * HI-05: UUID próprio da extensão, gerado na primeira análise e guardado.
 * É diferente do id do site (limitação aceita em specs/api.md).
 */
export async function obterClienteId(armazenamento: ArmazenamentoChaves): Promise<string> {
  const salvo = await armazenamento.get(CHAVE_CLIENTE_ID);
  if (salvo !== undefined && UUID.test(salvo)) return salvo;
  const id = crypto.randomUUID();
  await armazenamento.set(CHAVE_CLIENTE_ID, id);
  return id;
}

/**
 * Pedidos simultâneos dividem a mesma leitura: sem isso, os dois primeiros gerariam ids diferentes e
 * uma das análises ficaria presa a um id já substituído. A promessa é solta ao terminar (com ou sem
 * erro), então o próximo pedido volta a ler o que está guardado.
 */
export function criarObtentorDeClienteId(
  armazenamento: ArmazenamentoChaves,
): () => Promise<string> {
  let pendente: Promise<string> | undefined;
  return () => {
    pendente ??= obterClienteId(armazenamento).finally(() => {
      pendente = undefined;
    });
    return pendente;
  };
}

function ehObjeto(valor: unknown): valor is Record<string, unknown> {
  return typeof valor === "object" && valor !== null;
}

const CLASSIFICACOES: ReadonlySet<unknown> = new Set<Classificacao>([
  "dangerous",
  "suspicious",
  "safe",
  "inconclusive",
  "refused",
]);

/** Confere o que o popup usa: um corpo fora do formato não pode quebrar a tela. */
export function ehAnalise(valor: unknown): valor is Analise {
  if (!ehObjeto(valor) || typeof valor.id !== "string" || !ehObjeto(valor.veredito)) return false;
  if (typeof valor.url_analisada !== "string") return false;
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

function ehCorpoErro(valor: unknown): valor is { erro: { codigo: string; mensagem: string } } {
  return (
    ehObjeto(valor) &&
    ehObjeto(valor.erro) &&
    typeof valor.erro.codigo === "string" &&
    typeof valor.erro.mensagem === "string"
  );
}

function lerRetryAfter(valor: string | null): number | null {
  if (valor === null) return null;
  const segundos = Number(valor);
  return Number.isFinite(segundos) && segundos >= 0 ? Math.ceil(segundos) : null;
}

// A API corta a análise em 20 s (API-06); 25 s cobre a rede e o Render acordando sem deixar o popup preso.
const TEMPO_LIMITE_MS = 25_000;

export function criarClienteIa(
  baseUrl: string,
  opcoes: { fetchFn?: typeof fetch; obterClienteId: () => string | Promise<string> },
): ClienteIa {
  const base = baseUrl.replace(/\/+$/, "");
  const fetchFn = opcoes.fetchFn ?? fetch;

  return {
    async analisarLink(url, signal) {
      const clienteId = await opcoes.obterClienteId();
      const controle = new AbortController();
      const timer = setTimeout(() => controle.abort(), TEMPO_LIMITE_MS);
      signal?.addEventListener("abort", () => controle.abort(), { once: true });
      let resposta: Response;
      try {
        // API-05: o link vai como `texto`; não há rota nem campo próprio para a extensão.
        resposta = await fetchFn(`${base}/api/analises`, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "X-Cliente-Id": clienteId,
          },
          body: JSON.stringify({ texto: url }),
          signal: controle.signal,
        });
      } catch (err) {
        clearTimeout(timer);
        if (signal?.aborted) throw err;
        // Falha de rede ou tempo-limite: a API nem respondeu (API-08).
        throw new ErroApi(0, "SEM_CONEXAO", MENSAGEM_SEM_CONEXAO);
      }

      const corpo: unknown = await resposta.json().catch(() => null);
      clearTimeout(timer);
      if (!resposta.ok) {
        const retryAfter = lerRetryAfter(resposta.headers.get("Retry-After"));
        if (ehCorpoErro(corpo)) {
          throw new ErroApi(resposta.status, corpo.erro.codigo, corpo.erro.mensagem, retryAfter);
        }
        throw new ErroApi(resposta.status, "ERRO_INTERNO", MENSAGEM_GENERICA, retryAfter);
      }
      if (!ehAnalise(corpo)) throw new ErroApi(500, "ERRO_INTERNO", MENSAGEM_GENERICA);
      return corpo;
    },
  };
}
