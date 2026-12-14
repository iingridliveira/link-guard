/**
 * I8a: em que ponto está a cena de abertura, a partir só da posição da rolagem.
 * Três momentos em sequência: traços → cor → relevo. Função pura: o mesmo ponto da página dá
 * sempre o mesmo quadro, então subir desfaz a sequência na ordem inversa.
 */
export type QuadroCena = {
  /** Quanto dos traços ainda falta desenhar: TRACADO_INICIAL no começo; 0 = completos. */
  tracado: number;
  /** 0 = preto e branco; 1 = cores da cena. */
  cor: number;
  /** 0 = placas planas, sem sombra; 1 = placas com faces laterais e sombras deslocadas. */
  relevo: number;
};

export type MedidasCena = {
  /** Topo do chão da cena (a faixa de baixo, que não gruda na tela), em relação ao início da página. */
  topoDoChao: number;
  alturaDoChao: number;
  /** window.scrollY */
  rolagem: number;
  alturaJanela: number;
  /** Quanto a página pode rolar no máximo (altura do documento − altura da janela). */
  rolagemMaxima: number;
};

/** No primeiro quadro, cerca de um terço dos traços já aparece: a tela nunca começa vazia. */
export const TRACADO_INICIAL = 0.65;

export const QUADRO_FINAL: QuadroCena = { tracado: 0, cor: 1, relevo: 1 };

/** Abaixo disso, a transição passaria rápido demais para ser lida: fica o quadro final, estático. */
export const FAIXA_MINIMA = 160;

const limitar = (n: number) => Math.max(0, Math.min(1, n));
const suave = (n: number) => {
  const t = limitar(n);
  return t * t * (3 - 2 * t);
};

export function calcularCena({
  topoDoChao,
  alturaDoChao,
  rolagem,
  alturaJanela,
  rolagemMaxima,
}: MedidasCena): QuadroCena {
  // A sequência começa quando o chão aparece no pé da janela e termina quando ele está inteiro
  // na tela (ou quando a página acaba, se acabar antes).
  const inicio = Math.max(0, topoDoChao - alturaJanela);
  const fim = Math.min(rolagemMaxima, topoDoChao + alturaDoChao - alturaJanela);
  const faixa = fim - inicio;
  if (faixa < FAIXA_MINIMA) return QUADRO_FINAL;

  const progresso = limitar((rolagem - inicio) / faixa);
  // Cada momento ocupa um terço da faixa, sem sobreposição: dá para ver um de cada vez.
  return {
    tracado: TRACADO_INICIAL * (1 - suave(progresso / 0.34)),
    cor: suave((progresso - 0.33) / 0.34),
    relevo: suave((progresso - 0.66) / 0.34),
  };
}
