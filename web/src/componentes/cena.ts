/**
 * I8a: quanto da cena de abertura está revelado, a partir só da posição da rolagem.
 * Função pura: o mesmo ponto da página dá sempre o mesmo quadro, então subir volta aos traços.
 */
export type QuadroCena = {
  /** 0 = só traços em preto e branco; 1 = cor e relevo. */
  revelar: number;
  /** Quanto do fio ainda falta desenhar (stroke-dashoffset, de 490 a 0). */
  tracado: number;
  /** Deslocamento das placas em px (de 18 a 0): o relevo "assenta" ao revelar. */
  profundidade: number;
};

export type MedidasCena = {
  /** Topo da cena em relação ao início da página, em px. */
  topoDaCena: number;
  /** window.scrollY */
  rolagem: number;
  alturaJanela: number;
  /** Quanto a página ainda pode rolar no máximo (altura do documento − altura da janela). */
  rolagemMaxima: number;
};

export const QUADRO_FINAL: QuadroCena = { revelar: 1, tracado: 0, profundidade: 0 };

const TRACADO_INICIAL = 490;
const PROFUNDIDADE_INICIAL = 18;
/** Abaixo disso, não há rolagem suficiente para a transição fazer sentido: mostra o quadro final. */
const FAIXA_MINIMA = 48;

const limitar = (n: number) => Math.max(0, Math.min(1, n));

export function calcularCena({
  topoDaCena,
  rolagem,
  alturaJanela,
  rolagemMaxima,
}: MedidasCena): QuadroCena {
  // A transição começa quando o topo da cena entra no último décimo da janela. Começar mais tarde
  // deixaria a cena do celular (no fim da página, abaixo do formulário) sem rolagem para revelar.
  const inicio = Math.max(0, topoDaCena - alturaJanela * 0.9);
  const faixa = Math.min(320, alturaJanela * 0.39, rolagemMaxima - inicio);
  if (faixa < FAIXA_MINIMA) return QUADRO_FINAL;

  const progresso = limitar((rolagem - inicio) / faixa);
  // O fio é desenhado na primeira metade; a cor entra depois, com aceleração suave (smoothstep).
  const r = limitar((progresso - 0.32) / 0.6);
  const revelar = r * r * (3 - 2 * r);
  return {
    revelar,
    tracado: TRACADO_INICIAL * (1 - limitar(progresso / 0.52)),
    profundidade: PROFUNDIDADE_INICIAL * (1 - revelar),
  };
}
