import type { ApiMural } from "../api/tipos";
import { ErroAnalise } from "./ErroAnalise";
import { formatarData } from "./TelaHistorico";
import { useCarregar } from "./useCarregar";

/**
 * MU-04: alertas mais recentes (ordem da API), com domínio desarmado (`[.]`), marca imitada e data.
 * API-09: todo texto da API entra como texto do React, nunca como HTML.
 */
export function TelaMural({ api }: { api: Pick<ApiMural, "listarMural"> }) {
  const { estado, recarregar } = useCarregar((signal) => api.listarMural(signal), "mural");

  return (
    <section aria-labelledby="titulo-mural">
      <h1 id="titulo-mural" tabIndex={-1}>
        Mural de golpes
      </h1>
      <p className="subtitulo">
        Links que pessoas analisaram aqui, que o Link Guard classificou como golpe e que elas
        decidiram publicar. Os pontos aparecem como <span className="mural__dominio">[.]</span> para
        o endereço não virar link. Não abra esses sites.
      </p>

      <div role="status" className="aviso">
        {estado.fase === "carregando" ? "Carregando o mural…" : ""}
      </div>

      {estado.fase === "erro" && (
        <ErroAnalise
          erro={estado.erro}
          recebidoEm={estado.recebidoEm}
          aoTentarDeNovo={recarregar}
        />
      )}

      {estado.fase === "ok" && estado.dados.length === 0 && (
        <div className="vazio">
          <p>Ainda não há alertas no mural.</p>
        </div>
      )}

      {estado.fase === "ok" && estado.dados.length > 0 && (
        <ol className="mural">
          {estado.dados.map((alerta, i) => (
            <li key={`${alerta.dominio}-${i}`} className="mural__item">
              <span className="mural__dominio">{alerta.dominio}</span>
              <time className="mural__data" dateTime={alerta.publicada_em}>
                {formatarData(alerta.publicada_em)}
              </time>
              {alerta.marca !== null && <span className="mural__marca">Imita: {alerta.marca}</span>}
              <p className="mural__aviso">{alerta.aviso}</p>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}
