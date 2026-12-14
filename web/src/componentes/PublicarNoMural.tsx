import { useEffect, useRef, useState } from "react";
import {
  ErroApi,
  MENSAGEM_GENERICA,
  podePublicarNoMural,
  type AlertaMural,
  type Analise,
  type ApiMural,
  type PropostaMural,
} from "../api/tipos";
import { ErroAnalise } from "./ErroAnalise";

type Estado =
  | { fase: "inicial" }
  | { fase: "gerando" }
  | { fase: "previa"; proposta: PropostaMural }
  | { fase: "publicando"; proposta: PropostaMural }
  | { fase: "publicado"; alerta: AlertaMural }
  | { fase: "erro"; erro: ErroApi; recebidoEm: number; proposta: PropostaMural | null };

// A API responde 404 genérico para prévia expirada ou já usada (API-03); aqui o contexto é conhecido.
const MENSAGEM_PREVIA_EXPIRADA =
  "A prévia expirou ou já foi usada. Gere uma nova prévia para publicar.";

function comoErroApi(err: unknown): ErroApi {
  return err instanceof ErroApi ? err : new ErroApi(0, "ERRO_INTERNO", MENSAGEM_GENERICA);
}

/**
 * MU-01: só aparece para golpe com confiança ≥ 0,8 e sem sinais de manipulação.
 * MU-02: a prévia vem do backend e só é publicada depois de "Confirmar publicação".
 * MU-03: a prévia é fixa (domínio desarmado, marca do catálogo, aviso padrão), sem campo editável.
 * API-09: todo texto da API entra como texto do React, nunca como HTML.
 */
export function PublicarNoMural({
  api,
  analise,
}: {
  api: Pick<ApiMural, "criarProposta" | "publicarNoMural">;
  analise: Analise;
}) {
  const [estado, setEstado] = useState<Estado>({ fase: "inicial" });
  const titulo = useRef<HTMLHeadingElement>(null);
  const ativo = useRef(true);
  useEffect(() => {
    ativo.current = true;
    return () => {
      ativo.current = false;
    };
  }, []);

  // Ao abrir a prévia ou concluir, o foco vai para o título do bloco (teclado e leitor de tela).
  useEffect(() => {
    if (estado.fase === "previa" || estado.fase === "publicado") titulo.current?.focus();
  }, [estado.fase]);

  if (!podePublicarNoMural(analise.veredito)) return null;

  async function gerarPrevia() {
    setEstado({ fase: "gerando" });
    try {
      const proposta = await api.criarProposta(analise.id);
      if (ativo.current) setEstado({ fase: "previa", proposta });
    } catch (err) {
      if (ativo.current)
        setEstado({ fase: "erro", erro: comoErroApi(err), recebidoEm: Date.now(), proposta: null });
    }
  }

  async function publicar(proposta: PropostaMural) {
    setEstado({ fase: "publicando", proposta });
    try {
      const alerta = await api.publicarNoMural(proposta.proposta_id);
      if (ativo.current) setEstado({ fase: "publicado", alerta });
    } catch (err) {
      if (ativo.current)
        setEstado({ fase: "erro", erro: comoErroApi(err), recebidoEm: Date.now(), proposta });
    }
  }

  const ocupado = estado.fase === "gerando" || estado.fase === "publicando";

  return (
    <section className="mural-publicar" aria-labelledby="titulo-publicar-mural">
      {(estado.fase === "previa" || estado.fase === "publicando") && (
        <>
          <h2 id="titulo-publicar-mural" ref={titulo} tabIndex={-1}>
            Confira o alerta antes de publicar
          </h2>
          <Previa proposta={estado.proposta} />
          <p className="ajuda">
            Este texto é fixo e não pode ser editado. Depois de publicado, qualquer pessoa vê o
            alerta no mural, e você não consegue apagá-lo.
          </p>
          <div className="mural-publicar__botoes">
            <button
              type="button"
              className="botao-perigo"
              disabled={ocupado}
              onClick={() => void publicar(estado.proposta)}
            >
              {estado.fase === "publicando" ? "Publicando…" : "Confirmar publicação"}
            </button>
            <button
              type="button"
              className="botao-secundario"
              disabled={ocupado}
              onClick={() => setEstado({ fase: "inicial" })}
            >
              Cancelar
            </button>
          </div>
        </>
      )}

      {estado.fase === "publicado" && (
        <>
          <h2 id="titulo-publicar-mural" ref={titulo} tabIndex={-1}>
            Avisar outras pessoas
          </h2>
          <p role="status">Alerta publicado no mural.</p>
          <a className="botao-link" href="#/mural">
            Ver o mural
          </a>
        </>
      )}

      {(estado.fase === "inicial" || estado.fase === "gerando" || estado.fase === "erro") && (
        <>
          <h2 id="titulo-publicar-mural" ref={titulo} tabIndex={-1}>
            Avisar outras pessoas
          </h2>
          <p>
            Você pode publicar um alerta sobre este link no mural público de golpes. Antes,
            mostramos exatamente o que vai aparecer.
          </p>
          {estado.fase !== "erro" && (
            <button type="button" disabled={ocupado} onClick={() => void gerarPrevia()}>
              {estado.fase === "gerando" ? "Gerando a prévia…" : "Publicar alerta no mural"}
            </button>
          )}
          {estado.fase === "erro" && (
            <ErroDoMural
              erro={estado.erro}
              recebidoEm={estado.recebidoEm}
              proposta={estado.proposta}
              aoGerarPrevia={() => void gerarPrevia()}
              aoPublicar={(p) => void publicar(p)}
            />
          )}
        </>
      )}
    </section>
  );
}

function Previa({ proposta }: { proposta: PropostaMural }) {
  const { previa } = proposta;
  return (
    <dl className="mural-previa">
      <dt>Domínio</dt>
      <dd className="mural__dominio">{previa.dominio}</dd>
      {previa.marca !== null && (
        <>
          <dt>Marca imitada</dt>
          <dd>{previa.marca}</dd>
        </>
      )}
      <dt>Aviso</dt>
      <dd>{previa.aviso}</dd>
    </dl>
  );
}

/**
 * Prévia inválida (409) ou expirada (404 ao publicar): oferece gerar outra.
 * Já publicada (409): aponta para o mural. Demais: ErroAnalise, que só oferece nova tentativa nos
 * códigos da API-08 e repete o último passo (a mesma prévia, se o erro foi ao publicar).
 */
function ErroDoMural({
  erro,
  recebidoEm,
  proposta,
  aoGerarPrevia,
  aoPublicar,
}: {
  erro: ErroApi;
  recebidoEm: number;
  proposta: PropostaMural | null;
  aoGerarPrevia: () => void;
  aoPublicar: (proposta: PropostaMural) => void;
}) {
  const alerta = useRef<HTMLParagraphElement>(null);
  const previaVencida =
    erro.codigo === "PROPOSTA_INVALIDA" || (erro.codigo === "NAO_ENCONTRADA" && proposta !== null);
  const especial = previaVencida || erro.codigo === "JA_PUBLICADA";
  useEffect(() => {
    if (especial) alerta.current?.focus();
  }, [recebidoEm, especial]);

  if (!especial) {
    return (
      <ErroAnalise
        erro={erro}
        recebidoEm={recebidoEm}
        aoTentarDeNovo={() => (proposta === null ? aoGerarPrevia() : aoPublicar(proposta))}
      />
    );
  }

  const mensagem = erro.codigo === "NAO_ENCONTRADA" ? MENSAGEM_PREVIA_EXPIRADA : erro.mensagem;
  return (
    <div className="erro">
      <p className="erro__mensagem" role="alert" ref={alerta} tabIndex={-1}>
        {mensagem}
      </p>
      {previaVencida ? (
        <button type="button" onClick={aoGerarPrevia}>
          Gerar nova prévia
        </button>
      ) : (
        <a className="botao-link" href="#/mural">
          Ver o mural
        </a>
      )}
    </div>
  );
}
