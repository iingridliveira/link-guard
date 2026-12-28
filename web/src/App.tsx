import { useEffect, useRef, useState } from "react";
import type { ApiAnalises, ApiMural } from "./api/tipos";
import { escolherApi, muralHabilitado as muralNoAmbiente } from "./api";
import { CenaAbertura } from "./componentes/CenaAbertura";
import { Marca } from "./componentes/Marca";
import { TelaAjuda } from "./componentes/TelaAjuda";
import { TelaAnalise } from "./componentes/TelaAnalise";
import { TelaDetalhe } from "./componentes/TelaDetalhe";
import { TelaHistorico } from "./componentes/TelaHistorico";
import { TelaMural } from "./componentes/TelaMural";
import { irPara, useRota, type Rota } from "./rota";

const apiPadrao = escolherApi();
const muralPadrao = muralNoAmbiente();

function chaveDa(rota: Rota): string {
  return rota.tela === "detalhe" ? `detalhe:${rota.id}` : rota.tela;
}

export function App({
  api = apiPadrao,
  apiMural = apiPadrao,
  muralHabilitado = muralPadrao,
}: {
  api?: ApiAnalises;
  apiMural?: ApiMural;
  /** I7: VITE_MURAL_HABILITADO=1. Desligado, o site não mostra o mural nem o botão de publicar. */
  muralHabilitado?: boolean;
}) {
  const rotaPedida = useRota();
  // Com o mural desligado, #/mural cai na tela inicial (o backend nem registra as rotas).
  const rota: Rota =
    rotaPedida.tela === "mural" && !muralHabilitado ? { tela: "analisar" } : rotaPedida;
  const mural = muralHabilitado ? apiMural : undefined;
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
    <>
      <header className="barra">
        <div className="barra__conteudo">
          <a className="marca" href="#/">
            <Marca />
            Link Guard
          </a>
          <nav className="navegacao" aria-label="Principal">
            <a href="#/" aria-current={rota.tela === "analisar" ? "page" : undefined}>
              Analisar
            </a>
            <a href="#/historico" aria-current={rota.tela === "historico" ? "page" : undefined}>
              Histórico
            </a>
            <a href="#/ajuda" aria-current={rota.tela === "ajuda" ? "page" : undefined}>
              Já caí no golpe
            </a>
            {muralHabilitado && (
              <a href="#/mural" aria-current={rota.tela === "mural" ? "page" : undefined}>
                Mural de golpes
              </a>
            )}
          </nav>
        </div>
      </header>

      <main ref={pagina} className={`pagina pagina--${rota.tela}`}>
        {rota.tela === "analisar" && (
          <div className="abertura">
            {/* I8a: a análise vem antes da cena no DOM e na leitura; a cena é só decorativa. */}
            <div className="abertura__ferramenta">
              <header className="cabecalho">
                <h1 tabIndex={-1}>Esse link é golpe?</h1>
                <p className="subtitulo">
                  Cole a mensagem que você recebeu por WhatsApp, SMS ou e-mail. A gente analisa o
                  link e explica o resultado.
                </p>
              </header>
              <TelaAnalise api={api} mural={mural} />
            </div>
            <CenaAbertura />
          </div>
        )}
        {rota.tela === "historico" && <TelaHistorico api={api} aviso={aviso} />}
        {rota.tela === "ajuda" && <TelaAjuda />}
        {rota.tela === "mural" && <TelaMural api={apiMural} />}
        {rota.tela === "detalhe" && (
          <TelaDetalhe
            key={rota.id}
            api={api}
            id={rota.id}
            mural={mural}
            aoApagar={() => {
              setAviso("Análise apagada.");
              irPara("#/historico");
            }}
          />
        )}
      </main>
    </>
  );
}
