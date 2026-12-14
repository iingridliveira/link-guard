import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { clienteIdDe } from "../app.js";
import type { Repositorio } from "../db/repositorio.js";
import type { PublicacaoPublica, RepositorioMural } from "../db/mural.js";
import { desarmarDominio, LIMITE_MURAL } from "../db/mural.js";
import { ErroApi } from "../erros.js";
import { criarLimitador, type Limitador } from "../limites.js";
import { AVISO_PADRAO, dominioRegistravel, marcaDoCatalogo } from "../mural-conteudo.js";

// S7b — mural (MU-01..MU-04). Só é registrado com MURAL_HABILITADO=true (ver buildApp).

/** Quanto tempo a prévia vale para ser confirmada. */
export const PRAZO_PROPOSTA_MS = 15 * 60 * 1000;
export const CONFIANCA_MINIMA = 0.8;

export interface DepsMural {
  repo: Repositorio;
  mural: RepositorioMural;
  /** Gravações por minuto por IP (o mural tem contadores próprios: não consome o limite das análises). */
  limitePorIpMin?: number;
  limitador?: Limitador;
  /** Relógio injetável (ms desde a época). */
  agora?: () => number;
}

// strict: nenhum campo extra (nada de texto editável neste contrato).
const PropostaSchema = z.strictObject({ analise_id: z.uuid() });
const PublicacaoSchema = z.strictObject({ proposta_id: z.uuid(), confirmado: z.literal(true) });

/** HI-04: falha do banco vira 503 BANCO_INDISPONIVEL. */
async function comBanco<T>(fn: () => Promise<T>): Promise<T> {
  try {
    return await fn();
  } catch (err) {
    if (err instanceof ErroApi) throw err;
    throw new ErroApi(503, "BANCO_INDISPONIVEL");
  }
}

/** DTO público: sem id interno, análise, cliente ou proposta. */
function publico(p: PublicacaoPublica) {
  return { dominio: p.dominio, marca: p.marca, aviso: p.aviso, publicada_em: p.publicada_em };
}

export function registrarRotasMural(app: FastifyInstance, deps: DepsMural): void {
  const { repo, mural } = deps;
  const agoraFn = deps.agora ?? Date.now;
  const limitador =
    deps.limitador ??
    criarLimitador({
      limitePorIpMin: deps.limitePorIpMin ?? 20,
      tetoDiario: Number.MAX_SAFE_INTEGER,
      contarDoDia: async () => 0,
    });

  // MU-01: prévia privada. Nada vai para o mural aqui (MU-02).
  app.post("/api/mural/propostas", async (req, reply) => {
    const clienteId = clienteIdDe(req);
    const corpo = PropostaSchema.safeParse(req.body);
    if (!corpo.success) throw new ErroApi(400, "CORPO_INVALIDO");

    const liberar = await limitador.verificar(clienteId, req.ip);
    try {
      // API-03: de outro cliente = inexistente.
      const analise = await comBanco(() => repo.buscar(clienteId, corpo.data.analise_id));
      if (!analise) throw new ErroApi(404, "NAO_ENCONTRADA");

      const v = analise.veredito;
      const dominio = dominioRegistravel(analise.url_analisada);
      if (v.classificacao !== "dangerous" || v.confianca < CONFIANCA_MINIMA || dominio === null) {
        throw new ErroApi(422, "ANALISE_NAO_ELEGIVEL");
      }
      const dominioDesarmado = desarmarDominio(dominio);
      if (dominioDesarmado === null) throw new ErroApi(422, "ANALISE_NAO_ELEGIVEL");

      const agora = new Date(agoraFn());
      // Conteúdo 100% derivado: aviso fixo + domínio registrável + marca do catálogo. Nenhum texto da
      // análise, do agente ou do usuário entra aqui, e nenhuma chamada extra ao LLM é feita.
      const resultado = await comBanco(async () => {
        await mural.apagarPropostasExpiradas(agora); // cleanup oportunista e limitado
        return mural.proporPublicacao({
          clienteId,
          analiseId: analise.id,
          dominio,
          marca: marcaDoCatalogo(v.marca_imitada),
          aviso: AVISO_PADRAO,
          agora,
          expiraEm: new Date(agora.getTime() + PRAZO_PROPOSTA_MS),
        });
      });
      if (!resultado.ok) {
        if (resultado.erro === "ja_publicada") throw new ErroApi(409, "JA_PUBLICADA");
        if (resultado.erro === "analise_nao_encontrada") throw new ErroApi(404, "NAO_ENCONTRADA");
        throw new ErroApi(422, "ANALISE_NAO_ELEGIVEL");
      }
      return reply.code(201).send({
        proposta_id: resultado.proposta.id,
        expira_em: resultado.proposta.expira_em,
        previa: {
          dominio: dominioDesarmado,
          marca: marcaDoCatalogo(v.marca_imitada),
          aviso: AVISO_PADRAO,
        },
      });
    } finally {
      liberar();
    }
  });

  // MU-02: só publica a prévia guardada, com confirmação explícita do titular.
  app.post("/api/mural/publicacoes", async (req, reply) => {
    const clienteId = clienteIdDe(req);
    const corpo = PublicacaoSchema.safeParse(req.body);
    if (!corpo.success) throw new ErroApi(400, "CORPO_INVALIDO");

    const liberar = await limitador.verificar(clienteId, req.ip);
    try {
      const r = await comBanco(() =>
        mural.confirmarPublicacao(clienteId, corpo.data.proposta_id, new Date(agoraFn())),
      );
      if (!r.ok) {
        if (r.erro === "ja_publicada") throw new ErroApi(409, "JA_PUBLICADA");
        if (r.erro === "conteudo_invalido") throw new ErroApi(409, "PROPOSTA_INVALIDA");
        throw new ErroApi(404, "NAO_ENCONTRADA"); // inexistente, expirada ou de outro cliente
      }
      return reply.code(201).send(publico(r.publicacao));
    } finally {
      liberar();
    }
  });

  // MU-04: pública (o hook de X-Cliente-Id dispensa só este método + padrão de rota).
  app.get("/api/mural", async () => {
    const itens = await comBanco(() => mural.listarPublicas(LIMITE_MURAL));
    return { itens: itens.map(publico) };
  });
}
