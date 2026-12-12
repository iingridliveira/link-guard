import { useEffect, useRef, useState } from "react";
import type { ApiAnalises } from "./api/tipos";
import { escolherApi } from "./api";
import { TelaAnalise } from "./componentes/TelaAnalise";
import { TelaDetalhe } from "./componentes/TelaDetalhe";
import { TelaHistorico } from "./componentes/TelaHistorico";
import { irPara, useRota, type Rota } from "./rota";

const apiPadrao = escolherApi();

function chaveDa(rota: Rota): string {
  return rota.tela === "detalhe" ? `detalhe:${rota.id}` : rota.tela;
}

export function App({ api = apiPadrao }: { api?: ApiAnalises }) {
  const rota = useRota();
  const [aviso, setAviso] = useState<string | undefined>(undefined);
  const pagina = useRef<HTMLElement>(null);
  const primeiraTela = useRef(true);
  const chave = chaveDa(rota);

  // Ao trocar de tela, o foco vai para o título da nova página (teclado e leitor de tela).
  useEffect(() => {
    if (primeiraTela.current) {
      primeiraTela.current = false;
      return;
    }
    pagina.current?.querySelector<HTMLElement>("h1")?.focus();
  }, [chave]);

  // O aviso ("Análise apagada.") vale só para a tela seguinte.
  useEffect(() => {
    if (rota.tela !== "historico") setAviso(undefined);
  }, [rota.tela]);

  return (
    <div className="pagina">
      <nav className="navegacao" aria-label="Principal">
        <a href="#/" aria-current={rota.tela === "analisar" ? "page" : undefined}>
          Analisar
        </a>
        <a href="#/historico" aria-current={rota.tela === "historico" ? "page" : undefined}>
          Histórico
        </a>
      </nav>

      <main ref={pagina}>
        {rota.tela === "analisar" && (
          <>
            <header className="cabecalho">
              <h1 tabIndex={-1}>Esse link é golpe?</h1>
              <p className="subtitulo">
                Cole a mensagem que você recebeu por WhatsApp, SMS ou e-mail. A gente analisa o link
                e explica o resultado.
              </p>
            </header>
            <TelaAnalise api={api} />
          </>
        )}
        {rota.tela === "historico" && <TelaHistorico api={api} aviso={aviso} />}
        {rota.tela === "detalhe" && (
          <TelaDetalhe
            key={rota.id}
            api={api}
            id={rota.id}
            aoApagar={() => {
              setAviso("Análise apagada.");
              irPara("#/historico");
            }}
          />
        )}
      </main>
    </div>
  );
}
