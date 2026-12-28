// API simulada (specs/api.md, "API simulada"): ligada com VITE_API_SIMULADA=1 enquanto o S3 não está na main.
// Usa as regras locais do analyzer para o veredito. Gatilhos no texto reproduzem os erros:
// simular:429, simular:503-llm, simular:503-banco, simular:404.
// Histórico (I4): fica na memória da aba. Cenários: "vazio" (começa sem análises) e "banco-fora"
// (histórico responde 503 BANCO_INDISPONIVEL), escolhidos por VITE_API_SIMULADA=vazio|banco-fora.
// Mural (I7): propostas e alertas também ficam na memória da aba, com as regras de specs/api.md
// (prévia de uso único, 422 para análise não elegível, 409 para domínio já publicado).
import { analyzeUrlForAgent, extractUrls } from "@link-guard/analyzer";
import {
  contarCaracteres,
  ErroApi,
  LIMITE_TEXTO,
  podePublicarNoMural,
  type AlertaMural,
  type Analise,
  type AnaliseDetalhe,
  type ApiSite,
  type Classificacao,
  type PropostaMural,
  type ToolCall,
} from "./tipos";

export type CenarioSimulado = "padrao" | "vazio" | "banco-fora";

const EXEMPLOS = [
  "Seu Pix foi bloqueado! Regularize agora: https://itau-seguro-pix.com/cpf",
  "Oi, segue o link da reunião: https://www.google.com/calendar",
];

// Mesmas mensagens de backend/src/erros.ts.
const MENSAGENS = {
  SEM_LINK: "Não encontrei nenhum link para analisar.",
  TEXTO_LONGO: "O texto é longo demais. Envie até 5.000 caracteres.",
  NAO_ENCONTRADA: "Não encontramos o que você procurou.",
  LIMITE_EXCEDIDO: "Muitos pedidos em pouco tempo. Aguarde um instante e tente de novo.",
  BANCO_INDISPONIVEL: "O armazenamento está fora do ar agora. Tente de novo em instantes.",
  LLM_INDISPONIVEL: "A análise está indisponível agora. Tente de novo em instantes.",
  ANALISE_NAO_ELEGIVEL: "Esta análise não pode ser publicada no mural.",
  JA_PUBLICADA: "Esta análise já foi publicada no mural.",
} as const;

// Mesmo texto de AVISO_PADRAO em backend/src/mural-conteudo.ts.
const AVISO_MURAL =
  "Link classificado como perigoso pelo Link Guard. Não clique, não informe dados e avise quem recebeu a mensagem.";
const VALIDADE_PROPOSTA_MS = 15 * 60_000;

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

function montarAnalise(texto: string, urls: string[], criadaEm: Date, latenciaMs: number) {
  const [url = ""] = urls;
  const local = analyzeUrlForAgent(url);
  const motivos = local.motivos.slice(0, 5);
  const toolCalls: ToolCall[] = [
    {
      ordem: 1,
      tool: "analisar_url",
      argumentos: { url },
      resultado_resumo: `Regras locais: ${local.classificacao}.`,
      ok: true,
      latencia_ms: 2,
    },
  ];
  if (local.marca_imitada) {
    toolCalls.push({
      ordem: 2,
      tool: "buscar_marca",
      argumentos: { termo: local.marca_imitada },
      resultado_resumo: `Marca encontrada no catálogo: ${local.marca_imitada}.`,
      ok: true,
      latencia_ms: 1,
    });
  }
  toolCalls.push({
    ordem: toolCalls.length + 1,
    tool: "registrar_veredito",
    argumentos: { classificacao: local.classificacao },
    resultado_resumo: "Veredito registrado.",
    ok: true,
    latencia_ms: 0,
  });
  const analise: AnaliseDetalhe = {
    id: crypto.randomUUID(),
    criada_em: criadaEm.toISOString(),
    texto,
    url_analisada: url,
    outras_urls: Math.max(0, urls.length - 1),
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
    latencia_ms: latenciaMs,
    tool_calls: toolCalls,
  };
  return analise;
}

export function criarApiSimulada({
  atrasoMs = 1500,
  cenario = "padrao",
}: { atrasoMs?: number; cenario?: CenarioSimulado } = {}): ApiSite {
  // Da mais recente para a mais antiga, como a API (HI-02).
  const historico: AnaliseDetalhe[] =
    cenario === "vazio"
      ? []
      : EXEMPLOS.map((texto, i) =>
          montarAnalise(
            texto,
            extractUrls(texto),
            new Date(Date.now() - (i + 1) * 3_600_000),
            1800,
          ),
        );

  const propostas = new Map<string, PropostaMural & { analiseId: string }>();
  const mural: Array<AlertaMural & { analiseId: string }> = [];

  const naoEncontrada = () => new ErroApi(404, "NAO_ENCONTRADA", MENSAGENS.NAO_ENCONTRADA);
  function exigirBanco() {
    if (cenario === "banco-fora") {
      throw new ErroApi(503, "BANCO_INDISPONIVEL", MENSAGENS.BANCO_INDISPONIVEL);
    }
  }
  function semToolCalls(detalhe: AnaliseDetalhe): Analise {
    const analise: Analise & { tool_calls?: unknown } = { ...detalhe };
    delete analise.tool_calls;
    return analise;
  }

  return {
    async criarAnalise(texto, signal) {
      await esperar(atrasoMs, signal);
      for (const [gatilho, erro] of GATILHOS) if (texto.includes(gatilho)) throw erro();
      if (contarCaracteres(texto) > LIMITE_TEXTO) {
        throw new ErroApi(400, "TEXTO_LONGO", MENSAGENS.TEXTO_LONGO);
      }
      const urls = extractUrls(texto);
      if (urls.length === 0) throw new ErroApi(400, "SEM_LINK", MENSAGENS.SEM_LINK);
      exigirBanco();
      const analise = montarAnalise(texto, urls, new Date(), atrasoMs);
      historico.unshift(analise);
      return semToolCalls(analise);
    },
    async listarAnalises(signal) {
      await esperar(atrasoMs / 3, signal);
      exigirBanco();
      return historico.slice(0, 50).map(semToolCalls);
    },
    async obterAnalise(id, signal) {
      await esperar(atrasoMs / 3, signal);
      exigirBanco();
      const analise = historico.find((a) => a.id === id);
      if (!analise) throw naoEncontrada();
      return analise;
    },
    async apagarAnalise(id, signal) {
      await esperar(atrasoMs / 3, signal);
      exigirBanco();
      const i = historico.findIndex((a) => a.id === id);
      if (i === -1) throw naoEncontrada();
      historico.splice(i, 1);
      // Como o ON DELETE CASCADE do banco: a prévia some junto; o alerta já publicado continua.
      for (const [chave, proposta] of propostas) {
        if (proposta.analiseId === id) propostas.delete(chave);
      }
    },
    async criarProposta(analiseId, signal) {
      await esperar(atrasoMs / 3, signal);
      exigirBanco();
      const analise = historico.find((a) => a.id === analiseId);
      if (!analise) throw naoEncontrada();
      const local = analyzeUrlForAgent(analise.url_analisada);
      if (
        !podePublicarNoMural(analise.veredito) ||
        local.dominio_registravel === null ||
        local.dominio_oficial
      ) {
        throw new ErroApi(422, "ANALISE_NAO_ELEGIVEL", MENSAGENS.ANALISE_NAO_ELEGIVEL);
      }
      const dominio = local.dominio_registravel.replaceAll(".", "[.]");
      if (mural.some((a) => a.analiseId === analiseId || a.dominio === dominio)) {
        throw new ErroApi(409, "JA_PUBLICADA", MENSAGENS.JA_PUBLICADA);
      }
      const proposta = {
        proposta_id: crypto.randomUUID(),
        expira_em: new Date(Date.now() + VALIDADE_PROPOSTA_MS).toISOString(),
        previa: { dominio, marca: analise.veredito.marca_imitada, aviso: AVISO_MURAL },
      };
      propostas.set(proposta.proposta_id, { ...proposta, analiseId });
      return proposta;
    },
    async publicarNoMural(propostaId, signal) {
      await esperar(atrasoMs / 3, signal);
      exigirBanco();
      const proposta = propostas.get(propostaId);
      propostas.delete(propostaId); // uso único, como o DELETE ... RETURNING do backend
      if (!proposta || Date.parse(proposta.expira_em) <= Date.now()) throw naoEncontrada();
      if (mural.some((a) => a.dominio === proposta.previa.dominio)) {
        throw new ErroApi(409, "JA_PUBLICADA", MENSAGENS.JA_PUBLICADA);
      }
      const alerta: AlertaMural = { ...proposta.previa, publicada_em: new Date().toISOString() };
      mural.unshift({ ...alerta, analiseId: proposta.analiseId });
      return alerta;
    },
    async listarMural(signal) {
      await esperar(atrasoMs / 3, signal);
      exigirBanco();
      return mural.slice(0, 50).map(({ dominio, marca, aviso, publicada_em }) => ({
        dominio,
        marca,
        aviso,
        publicada_em,
      }));
    },
  };
}
