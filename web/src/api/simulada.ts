// API simulada (specs/api.md, "API simulada"): ligada com VITE_API_SIMULADA=1 enquanto o S3 não está na main.
// Usa as regras locais do analyzer para o veredito. Gatilhos no texto reproduzem os erros:
// simular:429, simular:503-llm, simular:503-banco, simular:404.
import { analyzeUrlForAgent, extractUrls } from "@link-guard/analyzer";
import { ErroApi, type Analise, type ApiAnalises, type Classificacao } from "./tipos";

// Mesmas mensagens de backend/src/erros.ts.
const MENSAGENS = {
  SEM_LINK: "Não encontrei nenhum link para analisar.",
  TEXTO_LONGO: "O texto é longo demais. Envie até 5.000 caracteres.",
  NAO_ENCONTRADA: "Não encontramos o que você procurou.",
  LIMITE_EXCEDIDO: "Muitos pedidos em pouco tempo. Aguarde um instante e tente de novo.",
  BANCO_INDISPONIVEL: "O armazenamento está fora do ar agora. Tente de novo em instantes.",
  LLM_INDISPONIVEL: "A análise está indisponível agora. Tente de novo em instantes.",
} as const;

const RECOMENDACOES: Record<Classificacao, string> = {
  dangerous:
    "Não clique no link nem informe dados. Se tiver dúvida, fale com a empresa pelo app ou site oficial.",
  suspicious:
    "Desconfie. Não informe senha nem códigos; acesse a empresa digitando o endereço oficial.",
  safe: "Não encontramos sinais de golpe, mas continue atento a pedidos de senha, Pix ou códigos.",
  inconclusive: "Não deu para concluir. Na dúvida, não clique e procure o canal oficial.",
  refused: "Não podemos ajudar com esse pedido.",
};

const GATILHOS: Array<[string, () => ErroApi]> = [
  ["simular:429", () => new ErroApi(429, "LIMITE_EXCEDIDO", MENSAGENS.LIMITE_EXCEDIDO, 30)],
  ["simular:503-llm", () => new ErroApi(503, "LLM_INDISPONIVEL", MENSAGENS.LLM_INDISPONIVEL)],
  ["simular:503-banco", () => new ErroApi(503, "BANCO_INDISPONIVEL", MENSAGENS.BANCO_INDISPONIVEL)],
  ["simular:404", () => new ErroApi(404, "NAO_ENCONTRADA", MENSAGENS.NAO_ENCONTRADA)],
];

const CONFIANCA: Record<Classificacao, number> = {
  dangerous: 0.9,
  suspicious: 0.7,
  safe: 0.6,
  inconclusive: 0.3,
  refused: 1,
};

function esperar(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (ms <= 0) return resolve();
    const timer = setTimeout(resolve, ms);
    signal?.addEventListener("abort", () => {
      clearTimeout(timer);
      reject(signal.reason);
    });
  });
}

export function criarApiSimulada({ atrasoMs = 1500 }: { atrasoMs?: number } = {}): ApiAnalises {
  return {
    async criarAnalise(texto, signal) {
      await esperar(atrasoMs, signal);
      for (const [gatilho, erro] of GATILHOS) if (texto.includes(gatilho)) throw erro();
      if (texto.length > 5000) throw new ErroApi(400, "TEXTO_LONGO", MENSAGENS.TEXTO_LONGO);
      const urls = extractUrls(texto);
      const [url] = urls;
      if (url === undefined) throw new ErroApi(400, "SEM_LINK", MENSAGENS.SEM_LINK);

      const local = analyzeUrlForAgent(url);
      const motivos = local.motivos.slice(0, 5);
      const analise: Analise = {
        id: crypto.randomUUID(),
        criada_em: new Date().toISOString(),
        texto,
        url_analisada: url,
        outras_urls: urls.length - 1,
        veredito: {
          classificacao: local.classificacao,
          confianca: CONFIANCA[local.classificacao],
          marca_imitada: local.marca_imitada,
          motivos: motivos.length > 0 ? motivos : ["Nenhum sinal de golpe nas regras locais."],
          recomendacao: RECOMENDACOES[local.classificacao],
          sinais_de_manipulacao: false,
        },
        tokens_entrada: 0,
        tokens_saida: 0,
        custo_usd: 0,
        latencia_ms: atrasoMs,
      };
      return analise;
    },
  };
}
