import { useEffect, useRef, useState } from "react";
import { ErroApi, MENSAGEM_GENERICA, type ApiAnalises } from "../api/tipos";
import { ErroAnalise } from "./ErroAnalise";

type Estado =
  | { fase: "parado" }
  | { fase: "confirmando" }
  | { fase: "apagando" }
  | { fase: "erro"; erro: ErroApi; recebidoEm: number };

/** HI-06: "Apagar análise" pede confirmação na própria página (sem window.confirm) antes de apagar. */
export function ApagarAnalise({
  api,
  id,
  aoApagar,
}: {
  api: Pick<ApiAnalises, "apagarAnalise">;
  id: string;
  aoApagar: () => void;
}) {
  const [estado, setEstado] = useState<Estado>({ fase: "parado" });
  const botaoApagar = useRef<HTMLButtonElement>(null);
  const botaoConfirmar = useRef<HTMLButtonElement>(null);
  const voltarFoco = useRef(false);

  useEffect(() => {
    if (estado.fase === "confirmando") botaoConfirmar.current?.focus();
    if (estado.fase === "parado" && voltarFoco.current) {
      voltarFoco.current = false;
      botaoApagar.current?.focus();
    }
  }, [estado.fase]);

  async function apagar() {
    setEstado({ fase: "apagando" });
    try {
      await api.apagarAnalise(id);
      aoApagar();
    } catch (err) {
      const erro = err instanceof ErroApi ? err : new ErroApi(0, "ERRO_INTERNO", MENSAGEM_GENERICA);
      setEstado({ fase: "erro", erro, recebidoEm: Date.now() });
    }
  }

  if (estado.fase === "confirmando" || estado.fase === "apagando") {
    const apagando = estado.fase === "apagando";
    return (
      <div className="confirmar" role="group" aria-labelledby="titulo-confirmar">
        <p id="titulo-confirmar">
          <strong>Apagar esta análise?</strong> Ela e o registro das consultas somem do seu
          histórico, e isso não pode ser desfeito.
        </p>
        <div className="confirmar__botoes">
          <button
            type="button"
            ref={botaoConfirmar}
            className="botao-perigo"
            onClick={() => void apagar()}
            disabled={apagando}
          >
            {apagando ? "Apagando…" : "Sim, apagar"}
          </button>
          <button
            type="button"
            className="botao-secundario"
            disabled={apagando}
            onClick={() => {
              voltarFoco.current = true;
              setEstado({ fase: "parado" });
            }}
          >
            Cancelar
          </button>
        </div>
      </div>
    );
  }

  return (
    <>
      <button
        type="button"
        ref={botaoApagar}
        className="botao-secundario"
        onClick={() => setEstado({ fase: "confirmando" })}
      >
        Apagar análise
      </button>
      {estado.fase === "erro" && (
        <ErroAnalise
          erro={estado.erro}
          recebidoEm={estado.recebidoEm}
          aoTentarDeNovo={() => void apagar()}
        />
      )}
    </>
  );
}
