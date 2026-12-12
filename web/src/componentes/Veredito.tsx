import { useEffect, useRef } from "react";
import type { Analise } from "../api/tipos";
import { ROTULOS } from "./rotulos";

/**
 * AL-05: classificação, confiança, marca imitada, até 5 motivos e recomendação.
 * API-09: todo texto do agente entra como filho de texto do React (escapado), nunca como HTML.
 */
export function Veredito({
  analise,
  focarAoMostrar = true,
}: {
  analise: Analise;
  /** Na tela de análise o foco vai para o resultado (AL-05); no detalhe, fica no título da página. */
  focarAoMostrar?: boolean;
}) {
  const titulo = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (focarAoMostrar) titulo.current?.focus();
  }, [analise.id, focarAoMostrar]);

  const { veredito } = analise;
  const rotulo = ROTULOS[veredito.classificacao];
  const confianca = Math.round(Math.min(1, Math.max(0, veredito.confianca)) * 100);

  return (
    <section
      className={`veredito veredito--${veredito.classificacao}`}
      aria-labelledby="titulo-resultado"
    >
      <h2 id="titulo-resultado" ref={titulo} tabIndex={-1}>
        Resultado
      </h2>
      <p className="veredito__selo">
        <span aria-hidden="true">{rotulo.icone}</span> <strong>{rotulo.texto}</strong>
        <span className="veredito__confianca">Confiança: {confianca}%</span>
      </p>

      <p className="veredito__link">
        Link analisado: <span className="veredito__url">{analise.url_analisada}</span>
        {analise.outras_urls > 0 && (
          <span className="veredito__outras">
            {" "}
            (a mensagem tinha mais {analise.outras_urls}{" "}
            {analise.outras_urls === 1 ? "link" : "links"}; analisamos só o primeiro)
          </span>
        )}
      </p>

      {veredito.marca_imitada && (
        <p className="veredito__marca">
          Imita a marca: <strong>{veredito.marca_imitada}</strong>
        </p>
      )}

      {veredito.sinais_de_manipulacao && (
        <p className="veredito__alerta">
          A página do link tentou manipular a análise. Isso é mais um sinal de golpe.
        </p>
      )}

      <h3 id="titulo-motivos">Motivos</h3>
      <ul aria-labelledby="titulo-motivos">
        {veredito.motivos.slice(0, 5).map((motivo, i) => (
          <li key={i}>{motivo}</li>
        ))}
      </ul>

      <h3>O que fazer</h3>
      <p className="veredito__recomendacao">{veredito.recomendacao}</p>
    </section>
  );
}
