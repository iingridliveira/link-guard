import { useCallback, useEffect, useRef, useState } from "react";
import { ErroApi, MENSAGEM_GENERICA } from "../api/tipos";

export type Carregamento<T> =
  | { fase: "carregando" }
  | { fase: "ok"; dados: T }
  | { fase: "erro"; erro: ErroApi; recebidoEm: number };

/**
 * Carrega dados da API ao montar e quando `chave` muda; cancela o pedido ao desmontar.
 * Erro que não é ErroApi vira ERRO_INTERNO com a mensagem genérica (a tela nunca quebra).
 */
export function useCarregar<T>(
  carregar: (signal: AbortSignal) => Promise<T>,
  chave: string,
): { estado: Carregamento<T>; recarregar: () => void } {
  const [estado, setEstado] = useState<Carregamento<T>>({ fase: "carregando" });
  const [tentativa, setTentativa] = useState(0);
  // `carregar` muda a cada render; quem decide quando recarregar é `chave` (e `tentativa`).
  const carregarAtual = useRef(carregar);
  carregarAtual.current = carregar;

  useEffect(() => {
    const controle = new AbortController();
    setEstado({ fase: "carregando" });
    carregarAtual.current(controle.signal).then(
      (dados) => {
        if (!controle.signal.aborted) setEstado({ fase: "ok", dados });
      },
      (err: unknown) => {
        if (controle.signal.aborted) return;
        const erro =
          err instanceof ErroApi ? err : new ErroApi(0, "ERRO_INTERNO", MENSAGEM_GENERICA);
        setEstado({ fase: "erro", erro, recebidoEm: Date.now() });
      },
    );
    return () => controle.abort();
  }, [chave, tentativa]);

  const recarregar = useCallback(() => setTentativa((t) => t + 1), []);
  return { estado, recarregar };
}
