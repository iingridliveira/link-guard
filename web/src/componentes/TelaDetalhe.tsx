import type { ApiAnalises, ApiMural } from "../api/tipos";
import { ApagarAnalise } from "./ApagarAnalise";
import { ErroAnalise } from "./ErroAnalise";
import { LinkAjuda } from "./LinkAjuda";
import { LinhaDoTempo } from "./LinhaDoTempo";
import { PublicarNoMural } from "./PublicarNoMural";
import { formatarData } from "./TelaHistorico";
import { useCarregar } from "./useCarregar";
import { Veredito } from "./Veredito";

/** HI-03: veredito e linha do tempo das tool calls; HI-06: apagar; HI-04 e API-03: erros da API. */
export function TelaDetalhe({
  api,
  id,
  aoApagar,
  mural,
}: {
  api: Pick<ApiAnalises, "obterAnalise" | "apagarAnalise">;
  id: string;
  aoApagar: () => void;
  /** I7: só com o mural habilitado (VITE_MURAL_HABILITADO=1). */
  mural?: Pick<ApiMural, "criarProposta" | "publicarNoMural">;
}) {
  const { estado, recarregar } = useCarregar((signal) => api.obterAnalise(id, signal), id);

  return (
    <section aria-labelledby="titulo-detalhe">
      <p className="voltar">
        <a href="#/historico">← Voltar ao histórico</a>
      </p>
      <h1 id="titulo-detalhe" tabIndex={-1}>
        Detalhe da análise
      </h1>

      <div role="status" className="aviso">
        {estado.fase === "carregando" ? "Carregando a análise…" : ""}
      </div>

      {estado.fase === "erro" && (
        <ErroAnalise
          erro={estado.erro}
          recebidoEm={estado.recebidoEm}
          aoTentarDeNovo={recarregar}
        />
      )}

      {estado.fase === "ok" && (
        <>
          <p className="subtitulo">
            Feita em{" "}
            <time dateTime={estado.dados.criada_em}>{formatarData(estado.dados.criada_em)}</time>
          </p>

          <Veredito analise={estado.dados} focarAoMostrar={false} />
          <LinkAjuda />
          {mural && <PublicarNoMural api={mural} analise={estado.dados} />}

          <h2>Mensagem enviada</h2>
          {estado.dados.texto === null ? (
            <p className="texto-enviado texto-enviado--apagado">
              O texto foi apagado depois de 30 dias. O veredito e as consultas continuam aqui.
            </p>
          ) : (
            <p className="texto-enviado">{estado.dados.texto}</p>
          )}

          <h2 id="titulo-linha-do-tempo">Como o agente chegou nisso</h2>
          <LinhaDoTempo toolCalls={estado.dados.tool_calls} />

          <div className="acoes">
            <ApagarAnalise api={api} id={id} aoApagar={aoApagar} />
          </div>
        </>
      )}
    </section>
  );
}
