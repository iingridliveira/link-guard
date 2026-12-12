export interface Etapa {
  titulo: string;
  detalhe?: string;
  estado: "concluida" | "em-andamento";
}

/** AL-06: carregamento com as etapas já concluídas. Só mostra etapas que de fato aconteceram. */
export function EtapasAnalise({ etapas }: { etapas: Etapa[] }) {
  return (
    <div className="etapas" role="status" aria-busy="true" aria-label="Andamento da análise">
      <ol>
        {etapas.map((etapa) => (
          <li key={etapa.titulo} className={`etapa etapa--${etapa.estado}`}>
            <span className="etapa__icone" aria-hidden="true">
              {etapa.estado === "concluida" ? "✓" : <span className="etapa__girando" />}
            </span>
            <span>
              <span className="etapa__titulo">{etapa.titulo}</span>
              {etapa.detalhe && <span className="etapa__detalhe">{etapa.detalhe}</span>}
              <span className="visualmente-oculto">
                {etapa.estado === "concluida" ? " (concluída)" : " (em andamento)"}
              </span>
            </span>
          </li>
        ))}
      </ol>
    </div>
  );
}
