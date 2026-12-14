import { ErroApi, MENSAGEM_GENERICA, podeTentarDeNovo, type Analise, type ClienteIa } from "../api";
import type { Classificacao } from "../api";

// Rótulos de specs/api.md ("Tipos"). O ícone repete a informação da cor, que nunca é o único sinal.
const ROTULOS: Record<Classificacao, { texto: string; icone: string }> = {
  dangerous: { texto: "Golpe", icone: "⛔" },
  suspicious: { texto: "Suspeito", icone: "⚠️" },
  safe: { texto: "Parece seguro", icone: "✅" },
  inconclusive: { texto: "Não deu para concluir", icone: "❔" },
  refused: { texto: "Pedido recusado", icone: "🚫" },
};

// ADR-0001 ("Aviso antes de analisar"): visível antes do envio, junto do botão.
// Neutro quanto ao provedor de LLM, que é escolhido por env no backend.
export const AVISO_ENVIO =
  "Ao analisar, o link inteiro é enviado ao servidor do Link Guard, que guarda o link e o resultado, " +
  "e a um serviço de IA externo. Não analise links com dados pessoais (códigos de acesso, CPF, e-mail).";

// Página que a dupla atualiza sem recompilar a extensão (provedor atual, o que é guardado e por quanto tempo).
export const URL_PRIVACIDADE =
  "https://github.com/iingridliveira/link-guard/blob/main/docs/PRIVACIDADE.md";

let proximoId = 0;

function elemento<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  classe: string,
  texto?: string,
): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  el.className = classe;
  // API-09: todo texto entra por textContent, nunca por innerHTML.
  if (texto !== undefined) el.textContent = texto;
  return el;
}

function blocoVeredito(analise: Analise): HTMLElement {
  const v = analise.veredito;
  const rotulo = ROTULOS[v.classificacao];
  const bloco = elemento("div", `ia ia--${v.classificacao}`);
  bloco.tabIndex = -1;

  bloco.append(
    elemento("p", "ia__rotulo", `${rotulo.icone} ${rotulo.texto}`),
    elemento("p", "ia__confianca", `Confiança da IA: ${Math.round(v.confianca * 100)}%`),
  );
  if (v.marca_imitada) {
    bloco.append(elemento("p", "ia__marca", `Marca imitada: ${v.marca_imitada}`));
  }
  const motivos = elemento("ul", "ia__motivos");
  for (const motivo of v.motivos) motivos.append(elemento("li", "", motivo));
  bloco.append(motivos, elemento("p", "ia__recomendacao", v.recomendacao));
  return bloco;
}

/** Monta o botão "Analisar com IA" de um link e cuida dos estados: carregando, veredito e erro (API-08, API-09). */
export function montarAnaliseIa(destino: HTMLElement, url: string, cliente: ClienteIa): void {
  const area = elemento("div", "ia-area");
  // Anuncia "Analisando…" e o resultado para leitor de tela sem roubar o foco.
  area.setAttribute("aria-live", "polite");
  destino.append(area);

  let timer: ReturnType<typeof setInterval> | undefined;

  function trocar(...filhos: HTMLElement[]) {
    clearInterval(timer);
    area.removeAttribute("aria-busy");
    area.replaceChildren(...filhos);
  }

  function mostrarInicio() {
    const botao = elemento("button", "botao", "Analisar com IA");
    botao.type = "button";
    botao.setAttribute("aria-label", `Analisar com IA o link ${url}`);
    botao.addEventListener("click", analisar);
    const aviso = elemento("p", "ia-aviso", `${AVISO_ENVIO} `);
    aviso.id = `ia-aviso-${++proximoId}`;
    const detalhes = elemento("a", "", "Detalhes de privacidade");
    detalhes.href = URL_PRIVACIDADE;
    detalhes.target = "_blank";
    detalhes.rel = "noopener noreferrer";
    aviso.append(detalhes);
    botao.setAttribute("aria-describedby", aviso.id);
    trocar(botao, aviso);
  }

  function mostrarErro(erro: ErroApi) {
    const alerta = elemento("p", "ia-erro", erro.mensagem);
    alerta.setAttribute("role", "alert");
    alerta.tabIndex = -1;
    trocar(alerta);
    alerta.focus();
    if (!podeTentarDeNovo(erro.codigo)) return;

    const tentar = elemento("button", "botao");
    tentar.type = "button";
    tentar.addEventListener("click", analisar);
    area.append(tentar);

    // No 429, o botão espera o Retry-After.
    const ate = Date.now() + (erro.retryAfterSegundos ?? 0) * 1000;
    const atualizar = () => {
      const restantes = Math.max(0, Math.ceil((ate - Date.now()) / 1000));
      tentar.disabled = restantes > 0;
      tentar.textContent = restantes > 0 ? `Tentar de novo em ${restantes} s` : "Tentar de novo";
      if (restantes === 0) clearInterval(timer);
    };
    atualizar();
    if (tentar.disabled) timer = setInterval(atualizar, 1000);
  }

  async function analisar() {
    trocar(elemento("p", "ia-carregando", "Analisando com IA… pode levar alguns segundos."));
    area.setAttribute("aria-busy", "true");
    try {
      const resultado = await cliente.analisarLink(url);
      const bloco = blocoVeredito(resultado);
      trocar(bloco);
      bloco.focus();
    } catch (err) {
      mostrarErro(
        err instanceof ErroApi ? err : new ErroApi(500, "ERRO_INTERNO", MENSAGEM_GENERICA),
      );
    }
  }

  mostrarInicio();
}
