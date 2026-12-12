import type { Classificacao } from "../api/tipos";

// Rótulos de specs/api.md ("Tipos"). O ícone repete a informação da cor, que nunca é o único sinal.
export const ROTULOS: Record<Classificacao, { texto: string; icone: string }> = {
  dangerous: { texto: "Golpe", icone: "⛔" },
  suspicious: { texto: "Suspeito", icone: "⚠️" },
  safe: { texto: "Parece seguro", icone: "✅" },
  inconclusive: { texto: "Não deu para concluir", icone: "❔" },
  refused: { texto: "Pedido recusado", icone: "🚫" },
};
