import { useEffect, useRef } from "react";
import { podeTentarDeNovo, type ErroApi } from "../api/tipos";
import { useSegundosRestantes } from "./useSegundosRestantes";

/**
 * AL-10: mostra erro.mensagem (texto da API, sempre como texto) e, só nos códigos da API-08,
 * "Tentar de novo"; no 429, o botão espera o Retry-After.
 * O alerta tem só a mensagem (a contagem fica fora, para não ser relida a cada segundo) e recebe o foco
 * a cada erro novo, para quem usa teclado ou leitor de tela não ficar no <body>.
 */
export function ErroAnalise({
  erro,
  recebidoEm,
  aoTentarDeNovo,
}: {
  erro: ErroApi;
  recebidoEm: number;
  aoTentarDeNovo: () => void;
}) {
  const restantes = useSegundosRestantes(recebidoEm + (erro.retryAfterSegundos ?? 0) * 1000);
  const permite = podeTentarDeNovo(erro.codigo);
  const alerta = useRef<HTMLParagraphElement>(null);
  useEffect(() => alerta.current?.focus(), [recebidoEm]);

  return (
    <div className="erro">
      <p className="erro__mensagem" role="alert" ref={alerta} tabIndex={-1}>
        {erro.mensagem}
      </p>
      {permite && (
        <button type="button" onClick={aoTentarDeNovo} disabled={restantes > 0}>
          {restantes > 0 ? `Tentar de novo em ${restantes} s` : "Tentar de novo"}
        </button>
      )}
    </div>
  );
}
