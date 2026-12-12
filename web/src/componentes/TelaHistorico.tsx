import type { ApiAnalises } from "../api/tipos";
import { ErroAnalise } from "./ErroAnalise";
import { ROTULOS } from "./rotulos";
import { useCarregar } from "./useCarregar";

const MAX_ITENS = 50;
const FORMATO_DATA = new Intl.DateTimeFormat("pt-BR", { dateStyle: "short", timeStyle: "short" });

export function formatarData(iso: string): string {
  const data = new Date(iso);
  return Number.isNaN(data.getTime()) ? iso : FORMATO_DATA.format(data);
}

/**
 * HI-02: últimas 50 análises deste navegador, da mais recente para a mais antiga (ordem da API).
 * HI-04: banco fora do ar mostra a mensagem da API e "Tentar de novo", sem quebrar a página.
 */
export function TelaHistorico({
  api,
  aviso,
}: {
  api: Pick<ApiAnalises, "listarAnalises">;
  aviso?: string;
}) {
  const { estado, recarregar } = useCarregar((signal) => api.listarAnalises(signal), "lista");

  return (
    <section aria-labelledby="titulo-historico">
      <h1 id="titulo-historico" tabIndex={-1}>
        Seu histórico
      </h1>
      <p className="subtitulo">
        As últimas {MAX_ITENS} análises feitas neste navegador. Ninguém mais vê esta lista.
      </p>

      <div role="status" className="aviso">
        {[aviso, estado.fase === "carregando" ? "Carregando seu histórico…" : ""]
          .filter(Boolean)
          .join(" ")}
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
          <p>Você ainda não analisou nenhuma mensagem neste navegador.</p>
          <a className="botao-link" href="#/">
            Analisar uma mensagem
          </a>
        </div>
      )}

      {estado.fase === "ok" && estado.dados.length > 0 && (
        <ol className="historico">
          {estado.dados.slice(0, MAX_ITENS).map((analise) => {
            const rotulo = ROTULOS[analise.veredito.classificacao];
            return (
              <li
                key={analise.id}
                className={`historico__item veredito--${analise.veredito.classificacao}`}
              >
                <a
                  className="historico__link"
                  href={`#/analises/${encodeURIComponent(analise.id)}`}
                >
                  {analise.url_analisada}
                </a>
                <span className="historico__selo">
                  <span aria-hidden="true">{rotulo.icone}</span> {rotulo.texto}
                </span>
                <time className="historico__data" dateTime={analise.criada_em}>
                  {formatarData(analise.criada_em)}
                </time>
              </li>
            );
          })}
        </ol>
      )}
    </section>
  );
}
