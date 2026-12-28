import { analyzeLink, extractUrls } from "@link-guard/analyzer";
import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import {
  contarCaracteres,
  ErroApi,
  LIMITE_TEXTO,
  MENSAGEM_GENERICA,
  type Analise,
  type ApiAnalises,
  type ApiMural,
} from "../api/tipos";
import { ErroAnalise } from "./ErroAnalise";
import { EtapasAnalise, type Etapa } from "./EtapasAnalise";
import { PublicarNoMural } from "./PublicarNoMural";
import { OutrosLinks } from "./OutrosLinks";
import { useSegundosRestantes } from "./useSegundosRestantes";
import { Veredito } from "./Veredito";

// Página que a dupla atualiza sem publicar o site de novo (provedor atual, o que é guardado e por quanto tempo).
const URL_PRIVACIDADE =
  "https://github.com/iingridliveira/link-guard/blob/main/docs/PRIVACIDADE.md";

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
  // Fim do Retry-After; fica fora do `estado` para editar a mensagem não furar a espera (API-08).
  const [liberaEm, setLiberaEm] = useState(0);
  const restantes = useSegundosRestantes(liberaEm);
  // API-13: mensagem cujo envio o servidor pode ter gravado sem a pessoa ver a resposta. Reenviar o mesmo
  // texto pede confirmação, para não duplicar a análise e o custo.
  const [textoIncerto, setTextoIncerto] = useState<string | null>(null);
  const [confirmarReenvio, setConfirmarReenvio] = useState(false);
  const pedidoAtual = useRef<AbortController | null>(null);
  const idEspera = useId();
  const idCampo = useId();
  const idAjuda = useId();
  const idAviso = useId();
  const carregando = estado.fase === "carregando";
  const vazio = texto.trim() === "";
  const tamanho = contarCaracteres(texto);

  useEffect(() => () => pedidoAtual.current?.abort(), []);

  /** O resultado na tela é sempre o da mensagem no campo: ao editar, o anterior (ou pendente) sai. */
  function aoEditar(novo: string) {
    if (carregando) setTextoIncerto(texto);
    setConfirmarReenvio(false);
    pedidoAtual.current?.abort();
    pedidoAtual.current = null;
    setTexto(novo);
    setEstado({ fase: "inicial" });
  }

  async function analisar() {
    if (vazio || carregando || Date.now() < liberaEm) return;
    if (texto.trim() === textoIncerto?.trim() && !confirmarReenvio) {
      setConfirmarReenvio(true);
      return;
    }
    const pedido = new AbortController();
    pedidoAtual.current = pedido;
    setTextoIncerto(null);
    setConfirmarReenvio(false);
    setEstado({ fase: "carregando", etapas: etapasIniciais(texto) });
    try {
      const analise = await api.criarAnalise(texto, pedido.signal);
      if (pedido === pedidoAtual.current) setEstado({ fase: "resultado", analise });
    } catch (err) {
      if (pedido !== pedidoAtual.current) return;
      const erro = err instanceof ErroApi ? err : new ErroApi(0, "ERRO_INTERNO", MENSAGEM_GENERICA);
      if (erro.codigo === "DEMOROU") setTextoIncerto(texto);
      const recebidoEm = Date.now();
      setLiberaEm(recebidoEm + (erro.retryAfterSegundos ?? 0) * 1000);
      setEstado({ fase: "erro", erro, recebidoEm });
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
          Cole o texto inteiro, com o link. Até {LIMITE_TEXTO.toLocaleString("pt-BR")} caracteres.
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
          onChange={(e) => aoEditar(e.target.value)}
          rows={6}
          placeholder="Ex.: Seu Pix foi bloqueado. Regularize em https://..."
        />
        <div className="formulario__rodape">
          <span className={tamanho > LIMITE_TEXTO ? "contador contador--excedido" : "contador"}>
            {tamanho.toLocaleString("pt-BR")}/{LIMITE_TEXTO.toLocaleString("pt-BR")}
          </span>
          <button
            type="submit"
            disabled={carregando || vazio || restantes > 0}
            aria-describedby={idEspera}
          >
            {carregando ? "Analisando…" : confirmarReenvio ? "Enviar mesmo assim" : "Analisar"}
          </button>
        </div>
        <p id={idEspera} className="ajuda">
          {restantes > 0
            ? `Você poderá analisar de novo em ${restantes} s.`
            : vazio
              ? "Cole uma mensagem para liberar a análise."
              : ""}
        </p>
      </form>

      <p role="status" className="ajuda">
        {confirmarReenvio
          ? "Esta mensagem já foi enviada e o resultado pode estar no histórico. Enviar de novo cria outra análise."
          : textoIncerto !== null &&
            estado.fase !== "erro" &&
            "O envio anterior pode ter sido concluído. Se foi, o resultado está no histórico."}
      </p>

      {estado.fase === "carregando" && <EtapasAnalise etapas={estado.etapas} />}
      {estado.fase === "resultado" && (
        <>
          <Veredito analise={estado.analise} />
          <OutrosLinks texto={texto} />
          <p>
            Já clicou, pagou ou passou algum dado? <a href="#/ajuda">Veja o que fazer agora</a>.
          </p>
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
