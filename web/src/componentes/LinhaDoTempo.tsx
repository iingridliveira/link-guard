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
          <p className="passo__resultado">{chamada.resultado_resumo}</p>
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
