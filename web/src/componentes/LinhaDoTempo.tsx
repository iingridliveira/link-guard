import type { ToolCall } from "../api/tipos";

// Nome amigável de cada tool; o nome técnico aparece ao lado (HI-03 pede a tool).
const NOMES: Record<string, string> = {
  analisar_url: "Regras locais do link",
  buscar_marca: "Catálogo de marcas oficiais",
  consultar_registro: "Registro do domínio",
  consultar_certificados: "Certificados do domínio",
  ler_pagina: "Leitura da página",
  registrar_veredito: "Veredito final",
};

function ehObjeto(valor: unknown): valor is Record<string, unknown> {
  return typeof valor === "object" && valor !== null && !Array.isArray(valor);
}

const CLASSIFICACAO: Record<string, string> = {
  dangerous: "sinais fortes de golpe",
  suspicious: "sinais de alerta",
  safe: "nenhum sinal de golpe",
};

const dias = (n: number) => `${n.toLocaleString("pt-BR")} ${n === 1 ? "dia" : "dias"}`;

function frase(tool: string, dados: unknown): string {
  const d = ehObjeto(dados) ? dados : {};
  switch (tool) {
    case "analisar_url": {
      const achado = CLASSIFICACAO[String(d.classificacao)];
      return achado ? `As regras locais encontraram ${achado}.` : "Regras locais aplicadas.";
    }
    case "buscar_marca":
      return d.encontrada === false
        ? "Nenhuma marca do catálogo corresponde à busca."
        : "Marca encontrada no catálogo.";
    case "consultar_registro":
      if (d.encontrado === false) return "O domínio não aparece no registro consultado.";
      return typeof d.idade_dias === "number"
        ? `Domínio registrado há ${dias(d.idade_dias)}.`
        : "Registro consultado, sem a data de criação.";
    case "consultar_certificados":
      return typeof d.dias_desde_primeiro === "number"
        ? `Primeiro certificado emitido há ${dias(d.dias_desde_primeiro)}.`
        : "Certificados consultados, sem uma data confiável.";
    case "ler_pagina":
      if (d.instrucoes_suspeitas === true) return "A página tentou dar instruções ao agente.";
      return d.tem_formulario_senha === true
        ? "Página lida: há um formulário que pede senha."
        : "Página lida.";
    case "registrar_veredito":
      return "Veredito registrado.";
    default:
      return "Consulta concluída.";
  }
}

/**
 * Frase para quem lê e, à parte, o registro técnico. O agente guarda JSON cortado em 2 KB: quando o
 * corte o deixa incompleto, a frase fica genérica. Texto que não é JSON já é legível e aparece como veio.
 */
function resumir(chamada: ToolCall): { texto: string; tecnico: string | null } {
  const bruto = chamada.resultado_resumo;
  if (!bruto.trimStart().startsWith("{")) return { texto: bruto, tecnico: null };
  if (!chamada.ok) return { texto: "Não foi possível concluir esta consulta.", tecnico: bruto };
  let dados: unknown;
  try {
    const lido: unknown = JSON.parse(bruto);
    dados = ehObjeto(lido) ? lido.dados : undefined;
  } catch {
    return { texto: "Consulta concluída.", tecnico: bruto };
  }
  return { texto: frase(chamada.tool, dados), tecnico: bruto };
}

function Resultado({ chamada }: { chamada: ToolCall }) {
  const { texto, tecnico } = resumir(chamada);
  return (
    <>
      <p className="passo__resultado">{texto}</p>
      {tecnico !== null && (
        <details className="passo__argumentos">
          <summary>Resultado técnico</summary>
          <pre>
            <code>{tecnico}</code>
          </pre>
        </details>
      )}
    </>
  );
}

function argumentosLegiveis(argumentos: unknown): string {
  try {
    return JSON.stringify(argumentos, null, 2) ?? String(argumentos);
  } catch {
    return String(argumentos);
  }
}

/**
 * HI-03: tool calls na ordem em que o agente as fez: tool, argumentos, resultado resumido,
 * se deu certo e quanto tempo levou. API-09: tudo como texto (filhos de texto do React).
 */
export function LinhaDoTempo({ toolCalls }: { toolCalls: ToolCall[] }) {
  if (toolCalls.length === 0) {
    return (
      <p className="linha-do-tempo__vazia">
        Nenhuma consulta registrada: esta análise usou só as regras locais.
      </p>
    );
  }
  const ordenadas = [...toolCalls].sort((a, b) => a.ordem - b.ordem);
  return (
    <ol className="linha-do-tempo" aria-labelledby="titulo-linha-do-tempo">
      {ordenadas.map((chamada) => (
        <li key={chamada.ordem} className={`passo ${chamada.ok ? "passo--ok" : "passo--falhou"}`}>
          <p className="passo__cabecalho">
            <strong>{NOMES[chamada.tool] ?? chamada.tool}</strong>{" "}
            <code className="passo__tool">{chamada.tool}</code>
          </p>
          <p className="passo__situacao">
            <span aria-hidden="true">{chamada.ok ? "✅" : "⚠️"}</span>{" "}
            {chamada.ok ? "Deu certo" : "Falhou"} ·{" "}
            <span className="passo__latencia">
              {chamada.latencia_ms.toLocaleString("pt-BR")} ms
            </span>
          </p>
          <Resultado chamada={chamada} />
          <details className="passo__argumentos">
            <summary>Argumentos</summary>
            <pre>
              <code>{argumentosLegiveis(chamada.argumentos)}</code>
            </pre>
          </details>
        </li>
      ))}
    </ol>
  );
}
