import { analyzeLink, extractUrls } from "@link-guard/analyzer";
import { ROTULOS } from "./rotulos";

const MAX_NA_LISTA = 5;

/**
 * AL-13: a análise completa vale só para o primeiro link (AL-01). Os demais passam pelas regras locais, no
 * navegador, para um link de golpe depois de um legítimo não ficar sem aviso. Nada a mais é enviado.
 */
export function OutrosLinks({ texto }: { texto: string }) {
  const [principal, ...resto] = extractUrls(texto);
  const outros = [...new Set(resto)].filter((url) => url !== principal);
  if (outros.length === 0) return null;
  const comAlerta = outros
    .map((url) => ({ url, verdict: analyzeLink(url).verdict }))
    .filter(({ verdict }) => verdict !== "safe");

  return (
    <section className="outros-links" aria-labelledby="titulo-outros-links">
      <h2 id="titulo-outros-links">Outros links da mensagem</h2>
      {comAlerta.length === 0 ? (
        <p>
          Fizemos só uma verificação rápida e não achamos sinais de golpe. Isso não garante que
          sejam seguros. Para a análise completa, cole um link por vez.
        </p>
      ) : (
        <>
          <p>
            <strong>Atenção: há sinais de golpe em outro link desta mensagem.</strong> Não clique.
          </p>
          <ul>
            {comAlerta.slice(0, MAX_NA_LISTA).map(({ url, verdict }) => (
              <li key={url}>
                <span aria-hidden="true">{ROTULOS[verdict].icone}</span>{" "}
                <strong>{ROTULOS[verdict].texto}:</strong>{" "}
                <span className="veredito__url">{url}</span>
              </li>
            ))}
          </ul>
          {comAlerta.length > MAX_NA_LISTA && <p>E mais {comAlerta.length - MAX_NA_LISTA}.</p>}
          <p>Foi uma verificação rápida. Para a análise completa, cole um link por vez.</p>
        </>
      )}
    </section>
  );
}
