import { analyzeLink, extractUrls } from "@link-guard/analyzer";
import { useId, useRef, useState, type FormEvent } from "react";
import {
  ErroApi,
  MENSAGEM_GENERICA,
  type Analise,
  type ApiAnalises,
  type ApiMural,
} from "../api/tipos";
import { ErroAnalise } from "./ErroAnalise";
import { EtapasAnalise, type Etapa } from "./EtapasAnalise";
import { PublicarNoMural } from "./PublicarNoMural";
import { Veredito } from "./Veredito";

// Página que a dupla atualiza sem publicar o site de novo (provedor atual, o que é guardado e por quanto tempo).
const URL_PRIVACIDADE =
  "https://github.com/iingridliveira/link-guard/blob/main/docs/PRIVACIDADE.md";

const LIMITE = 5000;

type Estado =
  | { fase: "inicial" }
  | { fase: "carregando"; etapas: Etapa[] }
  | { fase: "resultado"; analise: Analise }
  | { fase: "erro"; erro: ErroApi; recebidoEm: number };

/** Etapas que o navegador conclui na hora; a última espera o backend (a API não informa progresso). */
function etapasIniciais(texto: string): Etapa[] {
  const [url] = extractUrls(texto);
  if (url === undefined) {
    return [{ titulo: "Enviando a mensagem para análise", estado: "em-andamento" }];
  }
  analyzeLink(url); // verificação rápida local: mesmas regras da extensão
  return [
    { titulo: "Link encontrado", detalhe: url, estado: "concluida" },
    { titulo: "Verificação rápida no seu navegador", estado: "concluida" },
    {
      titulo: "Análise completa",
      detalhe: "registro do domínio, certificados e conteúdo da página",
      estado: "em-andamento",
    },
  ];
}

export function TelaAnalise({
  api,
  mural,
}: {
  api: Pick<ApiAnalises, "criarAnalise">;
  /** I7: só com o mural habilitado (VITE_MURAL_HABILITADO=1). */
  mural?: Pick<ApiMural, "criarProposta" | "publicarNoMural">;
}) {
  const [texto, setTexto] = useState("");
  const [estado, setEstado] = useState<Estado>({ fase: "inicial" });
  const pedidoAtual = useRef(0);
  const idCampo = useId();
  const idAjuda = useId();
  const idAviso = useId();
  const carregando = estado.fase === "carregando";

  async function analisar() {
    if (texto.trim() === "" || carregando) return;
    const pedido = ++pedidoAtual.current;
    setEstado({ fase: "carregando", etapas: etapasIniciais(texto) });
    try {
      const analise = await api.criarAnalise(texto);
      if (pedido === pedidoAtual.current) setEstado({ fase: "resultado", analise });
    } catch (err) {
      const erro = err instanceof ErroApi ? err : new ErroApi(0, "ERRO_INTERNO", MENSAGEM_GENERICA);
      if (pedido === pedidoAtual.current) setEstado({ fase: "erro", erro, recebidoEm: Date.now() });
    }
  }

  function aoEnviar(evento: FormEvent) {
    evento.preventDefault();
    void analisar();
  }

  return (
    <>
      <form className="formulario" onSubmit={aoEnviar} noValidate>
        <label htmlFor={idCampo}>Mensagem recebida</label>
        <p id={idAjuda} className="ajuda">
          Cole o texto inteiro, com o link. Até {LIMITE.toLocaleString("pt-BR")} caracteres.
        </p>
        {/* ADR-0001 ("Aviso antes de analisar"): neutro quanto ao provedor de LLM, escolhido por env no backend. */}
        <p id={idAviso} className="ajuda aviso-envio">
          Ao analisar, a mensagem inteira é enviada ao servidor do Link Guard e a um serviço de IA
          externo. O texto é apagado em 30 dias; o link e o resultado ficam guardados. Apague dados
          pessoais (nome, CPF, telefone, códigos) antes de colar.{" "}
          <a href={URL_PRIVACIDADE} target="_blank" rel="noopener noreferrer">
            Detalhes de privacidade
          </a>
        </p>
        <textarea
          id={idCampo}
          aria-describedby={`${idAjuda} ${idAviso}`}
          value={texto}
          onChange={(e) => setTexto(e.target.value)}
          rows={6}
          placeholder="Ex.: Seu Pix foi bloqueado. Regularize em https://..."
        />
        <div className="formulario__rodape">
          <span className={texto.length > LIMITE ? "contador contador--excedido" : "contador"}>
            {texto.length.toLocaleString("pt-BR")}/{LIMITE.toLocaleString("pt-BR")}
          </span>
          <button type="submit" disabled={carregando}>
            {carregando ? "Analisando…" : "Analisar"}
          </button>
        </div>
      </form>

      {estado.fase === "carregando" && <EtapasAnalise etapas={estado.etapas} />}
      {estado.fase === "resultado" && (
        <>
          <Veredito analise={estado.analise} />
          {mural && (
            <PublicarNoMural key={estado.analise.id} api={mural} analise={estado.analise} />
          )}
        </>
      )}
      {estado.fase === "erro" && (
        <ErroAnalise
          erro={estado.erro}
          recebidoEm={estado.recebidoEm}
          aoTentarDeNovo={() => void analisar()}
        />
      )}
    </>
  );
}
