import type { ApiAnalises } from "./api/tipos";
import { escolherApi } from "./api";
import { TelaAnalise } from "./componentes/TelaAnalise";

const apiPadrao = escolherApi();

export function App({ api = apiPadrao }: { api?: ApiAnalises }) {
  return (
    <main className="pagina">
      <header className="cabecalho">
        <h1>Esse link é golpe?</h1>
        <p className="subtitulo">
          Cole a mensagem que você recebeu por WhatsApp, SMS ou e-mail. A gente analisa o link e
          explica o resultado.
        </p>
      </header>
      <TelaAnalise api={api} />
    </main>
  );
}
