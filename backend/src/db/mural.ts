import { and, asc, count, desc, eq, gt, gte, inArray, lte, or } from "drizzle-orm";
import { analises, propostasMural, publicacoesMural } from "./schema.js";
import type { Banco } from "./repositorio.js";
import { contemDadosPessoais, dominioPermitidoNoMural } from "../mural-conteudo.js";

// S7a: só persistência. Sanitização do aviso, opt-in e rotas são do S7b.

export const LIMITE_MURAL = 50;
export const TAMANHO_MAXIMO_AVISO = 500;
export const LOTE_LIMPEZA_PROPOSTAS = 100;

/** Dados públicos do mural (MU-04). Nunca inclui cliente, análise, URL completa ou logs. */
export interface PublicacaoPublica {
  id: string;
  dominio: string;
  marca: string | null;
  aviso: string;
  publicada_em: string;
}

export interface NovaProposta {
  clienteId: string;
  analiseId: string;
  /** Só o host (ex.: banco-falso.example); sem esquema, path, query ou usuário. */
  dominio: string;
  marca: string | null;
  /** Já saneado pelo chamador (S7b). */
  aviso: string;
  agora: Date;
  expiraEm: Date;
}

export interface PropostaPrivada {
  id: string;
  expira_em: string;
}

export type ResultadoProposta =
  | { ok: true; proposta: PropostaPrivada }
  | { ok: false; erro: "dados_invalidos" | "analise_nao_encontrada" | "ja_publicada" };

export type ResultadoConfirmacao =
  | { ok: true; publicacao: PublicacaoPublica }
  | { ok: false; erro: "proposta_nao_encontrada" | "ja_publicada" | "conteudo_invalido" };

export interface OpcoesMural {
  /** Marcas que podem aparecer no mural (ex.: nomes de data/brands.json). */
  marcasPermitidas: ReadonlySet<string>;
  /**
   * S7b (MU-03): se informado, o aviso só pode ser uma destas strings fixas, na proposta E na publicação.
   * Sem ele o repositório ainda recusa avisos com e-mail, URL, domínio, CPF ou telefone.
   */
  avisosPermitidos?: ReadonlySet<string>;
}

/**
 * MU-04: troca cada ponto por `[.]`. Devolve null se não for um domínio permitido no mural
 * (formato, ICANN sem sufixo privado da PSL, sem dígitos longos, sem domínio oficial ou plataforma).
 */
export function desarmarDominio(dominio: string): string | null {
  const host = dominio.trim().toLowerCase();
  if (!dominioPermitidoNoMural(host)) return null;
  return host.replaceAll(".", "[.]");
}

/**
 * Remove propostas expiradas em lote limitado (para evitar DELETE ilimitado no banco).
 * Usada tanto no cleanup oportunista quanto na rotina agendada de retenção.
 */
export async function apagarPropostasExpiradasEmLote(
  db: Banco,
  agora: Date,
  limite = LOTE_LIMPEZA_PROPOSTAS,
): Promise<number> {
  const max = Math.max(1, Math.min(limite, LOTE_LIMPEZA_PROPOSTAS));
  const expiradas = db
    .select({ id: propostasMural.id })
    .from(propostasMural)
    .where(lte(propostasMural.expiraEm, agora))
    .orderBy(asc(propostasMural.expiraEm))
    .limit(max);
  const removidas = await db
    .delete(propostasMural)
    .where(inArray(propostasMural.id, expiradas))
    .returning({ id: propostasMural.id });
  return removidas.length;
}

function paraPublica(l: typeof publicacoesMural.$inferSelect): PublicacaoPublica {
  return {
    id: l.id,
    dominio: l.dominioDesarmado,
    marca: l.marca,
    aviso: l.aviso,
    publicada_em: l.publicadaEm.toISOString(),
  };
}

export function criarRepositorioMural(db: Banco, opcoes: OpcoesMural) {
  /** MU-03: aviso aceitável para ficar público. */
  const avisoOk = (aviso: string): boolean =>
    !contemDadosPessoais(aviso) &&
    (opcoes.avisosPermitidos === undefined || opcoes.avisosPermitidos.has(aviso));

  return {
    /**
     * Cria (ou substitui) a proposta PRIVADA da análise. Não publica nada (MU-02).
     * Uma proposta por análise (índice único); a análise precisa ser do cliente.
     */
    async proporPublicacao(nova: NovaProposta): Promise<ResultadoProposta> {
      const dominio = desarmarDominio(nova.dominio);
      const aviso = nova.aviso.trim();
      if (
        !dominio ||
        aviso.length === 0 ||
        aviso.length > TAMANHO_MAXIMO_AVISO ||
        !avisoOk(aviso) ||
        (nova.marca !== null && !opcoes.marcasPermitidas.has(nova.marca)) ||
        nova.expiraEm <= nova.agora
      ) {
        return { ok: false, erro: "dados_invalidos" };
      }
      return db.transaction(async (tx) => {
        const [analise] = await tx
          .select({ id: analises.id, sinaisDeManipulacao: analises.sinaisDeManipulacao })
          .from(analises)
          .where(and(eq(analises.id, nova.analiseId), eq(analises.clienteId, nova.clienteId)));
        if (!analise) return { ok: false, erro: "analise_nao_encontrada" } as const;
        if (analise.sinaisDeManipulacao) return { ok: false, erro: "dados_invalidos" } as const;

        const [publicada] = await tx
          .select({ id: publicacoesMural.id })
          .from(publicacoesMural)
          .where(
            or(
              eq(publicacoesMural.analiseId, nova.analiseId),
              eq(publicacoesMural.dominioDesarmado, dominio),
            ),
          )
          .limit(1);
        if (publicada) return { ok: false, erro: "ja_publicada" } as const;

        const valores = {
          clienteId: nova.clienteId,
          dominioDesarmado: dominio,
          marca: nova.marca,
          aviso,
          criadaEm: nova.agora,
          expiraEm: nova.expiraEm,
        };
        const [linha] = await tx
          .insert(propostasMural)
          .values({ analiseId: nova.analiseId, ...valores })
          .onConflictDoUpdate({ target: propostasMural.analiseId, set: valores })
          .returning({ id: propostasMural.id, expiraEm: propostasMural.expiraEm });
        if (!linha) throw new Error("Insert de proposta não devolveu linha.");
        return {
          ok: true,
          proposta: { id: linha.id, expira_em: linha.expiraEm.toISOString() },
        } as const;
      });
    },

    /**
     * Confirmação humana (MU-02): consome a proposta e publica na MESMA transação.
     * O DELETE ... RETURNING trava a linha: de duas confirmações concorrentes, só uma
     * consome; a outra vê zero linhas. O índice único em publicacoes_mural.analise_id
     * é a rede de segurança contra publicação duplicada da mesma análise.
     */
    async confirmarPublicacao(
      clienteId: string,
      propostaId: string,
      agora: Date,
    ): Promise<ResultadoConfirmacao> {
      return db.transaction(async (tx) => {
        const [proposta] = await tx
          .delete(propostasMural)
          .where(
            and(
              eq(propostasMural.id, propostaId),
              eq(propostasMural.clienteId, clienteId),
              gt(propostasMural.expiraEm, agora),
            ),
          )
          .returning();
        if (!proposta) return { ok: false, erro: "proposta_nao_encontrada" } as const;

        const [analise] = await tx
          .select({ sinaisDeManipulacao: analises.sinaisDeManipulacao })
          .from(analises)
          .where(eq(analises.id, proposta.analiseId));

        // MU-03: reconfere no ponto de publicação. Se algo saiu do permitido (inclusive análise
        // marcada com sinais de manipulação), a proposta já foi consumida (DELETE acima) e nada é
        // publicado: é preciso gerar uma nova prévia.
        if (
          !analise ||
          analise.sinaisDeManipulacao ||
          !avisoOk(proposta.aviso) ||
          desarmarDominio(proposta.dominioDesarmado.replaceAll("[.]", ".")) !==
            proposta.dominioDesarmado ||
          (proposta.marca !== null && !opcoes.marcasPermitidas.has(proposta.marca))
        ) {
          return { ok: false, erro: "conteudo_invalido" } as const;
        }

        const [linha] = await tx
          .insert(publicacoesMural)
          .values({
            analiseId: proposta.analiseId,
            dominioDesarmado: proposta.dominioDesarmado,
            marca: proposta.marca,
            aviso: proposta.aviso,
            publicadaEm: agora,
          })
          .onConflictDoNothing()
          .returning();
        if (!linha) return { ok: false, erro: "ja_publicada" } as const;
        return { ok: true, publicacao: paraPublica(linha) } as const;
      });
    },

    /** MU-04: mais recentes primeiro; seleciona só colunas públicas. */
    async listarPublicas(limite = LIMITE_MURAL): Promise<PublicacaoPublica[]> {
      const linhas = await db
        .select({
          id: publicacoesMural.id,
          dominioDesarmado: publicacoesMural.dominioDesarmado,
          marca: publicacoesMural.marca,
          aviso: publicacoesMural.aviso,
          publicadaEm: publicacoesMural.publicadaEm,
        })
        .from(publicacoesMural)
        .orderBy(desc(publicacoesMural.publicadaEm), desc(publicacoesMural.id))
        .limit(Math.max(1, Math.min(limite, LIMITE_MURAL)));
      return linhas.map((l) => paraPublica({ ...l, analiseId: null }));
    },

    /** Quantas publicações foram criadas no mural desde `desde` (para teto diário). */
    async contarPublicacoesDesde(desde: Date): Promise<number> {
      const [linha] = await db
        .select({ total: count() })
        .from(publicacoesMural)
        .where(gte(publicacoesMural.publicadaEm, desde));
      return Number(linha?.total ?? 0);
    },

    /** Retenção das propostas temporárias em lote limitado. Devolve quantas removeu. */
    async apagarPropostasExpiradas(agora: Date, limite = LOTE_LIMPEZA_PROPOSTAS): Promise<number> {
      return apagarPropostasExpiradasEmLote(db, agora, limite);
    },
  };
}

export type RepositorioMural = ReturnType<typeof criarRepositorioMural>;
