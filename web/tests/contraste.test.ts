import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

// Lido do disco: no Vitest o CSS importado (inclusive com ?raw) chega vazio, e no ambiente jsdom o
// import.meta.url não é file://. Os testes do web rodam com a pasta web/ como diretório atual.
const css = readFileSync(resolve(process.cwd(), "src/estilos.css"), "utf8");

// I8b: os pares de cor usados para texto nas telas precisam de contraste ≥ 4,5:1 (WCAG AA, texto
// normal); bordas de controles, ≥ 3:1. O teste lê os tokens do próprio estilos.css, então trocar uma
// cor por outra sem contraste quebra aqui, e não só na revisão visual.

function tokens(): Record<string, string> {
  const raiz = /:root\s*\{([^}]*)\}/.exec(css)?.[1] ?? "";
  const mapa: Record<string, string> = {};
  for (const [, nome, valor] of raiz.matchAll(/--([\w-]+):\s*(#[0-9a-fA-F]{6})\b/g)) {
    if (nome && valor) mapa[nome] = valor.toLowerCase();
  }
  return mapa;
}

function luminancia(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const v = parseInt(hex.slice(i, i + 2), 16) / 255;
    return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  }) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contraste(a: string, b: string): number {
  const [claro, escuro] = [luminancia(a), luminancia(b)].sort((x, y) => y - x) as [number, number];
  return (claro + 0.05) / (escuro + 0.05);
}

const T = tokens();
const cor = (nome: string) => {
  const valor = nome.startsWith("#") ? nome : T[nome];
  if (!valor) throw new Error(`token --${nome} não encontrado em estilos.css`);
  return valor;
};

/** [texto, fundo, onde aparece] */
const TEXTO: [string, string, string][] = [
  ["cor-texto", "cor-fundo", "texto da página"],
  ["cor-texto", "cor-superficie", "texto em painéis"],
  ["cor-texto-suave", "cor-fundo", "subtítulos e datas"],
  ["cor-texto-suave", "cor-superficie", "datas e detalhes em painéis"],
  ["cor-link", "cor-fundo", "links"],
  ["cor-link", "cor-superficie", "links em painéis"],
  ["cor-golpe", "cor-golpe-fundo", "selo Golpe, erro"],
  ["cor-suspeito", "cor-suspeito-fundo", "selo Suspeito"],
  ["cor-seguro", "cor-seguro-fundo", "selo Parece seguro"],
  ["cor-neutro", "cor-neutro-fundo", "selos Não deu para concluir e Pedido recusado"],
  ["cor-texto", "cor-golpe-fundo", "confirmação de exclusão"],
  ["cor-texto", "cor-suspeito-fundo", "aviso antes do envio"],
  ["cor-texto", "cor-seguro-fundo", "confiança dentro do selo"],
  ["cor-texto", "cor-neutro-fundo", "argumentos das consultas"],
  ["cor-golpe", "cor-superficie", "botão Apagar análise"],
  ["#ffffff", "cor-acao", "botões principais"],
  ["#ffffff", "cor-acao-hover", "botões principais (hover)"],
  ["#ffffff", "cor-golpe", "botão Sim, apagar"],
  ["#ffffff", "cor-seguro", "número do passo concluído"],
  ["#ffffff", "cor-suspeito", "número do passo que falhou"],
];

describe("contraste das cores do MIV", () => {
  it.each(TEXTO)("I8b: %s sobre %s (%s) tem contraste ≥ 4,5:1", (texto, fundo) => {
    expect(contraste(cor(texto), cor(fundo))).toBeGreaterThanOrEqual(4.5);
  });

  it.each([["cor-fundo"], ["cor-superficie"]])(
    "I8b: a borda dos controles sobre %s tem contraste ≥ 3:1",
    (fundo) => {
      expect(contraste(cor("cor-borda"), cor(fundo))).toBeGreaterThanOrEqual(3);
    },
  );
});
