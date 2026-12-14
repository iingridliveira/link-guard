import { useEffect, useRef } from "react";
import { QUADRO_FINAL, calcularCena, type QuadroCena } from "./cena";

const CONSULTA_REDUZIDO = "(prefers-reduced-motion: reduce)";

function aplicar(elemento: HTMLElement, quadro: QuadroCena) {
  elemento.style.setProperty("--tracado", String(quadro.tracado));
  elemento.style.setProperty("--cor", String(quadro.cor));
  elemento.style.setProperty("--relevo", String(quadro.relevo));
}

function prefereMenosMovimento(): MediaQueryList | undefined {
  return typeof window.matchMedia === "function" ? window.matchMedia(CONSULTA_REDUZIDO) : undefined;
}

/** Traço que se desenha com a rolagem: pathLength 1 deixa o --tracado (0 a 1) valer para qualquer tamanho. */
function Fio({ d, className = "" }: { d: string; className?: string }) {
  return <path className={`cena__fio ${className}`} d={d} pathLength={1} />;
}

/** Traços que entram pela lateral, correm ao lado do formulário e descem até o chão. */
const FIOS_DA_ALA = [
  "M0 110C110 110 196 150 212 250V800C212 880 160 940 80 1000",
  "M0 330C70 330 150 370 164 450V740C164 840 90 900 0 950",
];

function Ala({ lado }: { lado: "esquerda" | "direita" }) {
  return (
    <svg
      className={`cena__ala cena__ala--${lado}`}
      viewBox="0 0 240 1000"
      preserveAspectRatio="none"
      focusable="false"
    >
      <g className="cena__sombra" stroke="#8d76a1">
        {FIOS_DA_ALA.map((d) => (
          <Fio key={d} d={d} />
        ))}
      </g>
      <g className="cena__traco" stroke="#f6f6f6">
        <path className="cena__grade" d="M0 560 240 500M0 640 240 610M0 720 240 720" />
        {FIOS_DA_ALA.map((d) => (
          <Fio key={d} d={d} />
        ))}
      </g>
      <g className="cena__cor">
        <Fio d={FIOS_DA_ALA[0] ?? ""} className="cena__fio--ouro" />
        <Fio d={FIOS_DA_ALA[1] ?? ""} className="cena__fio--menta" />
      </g>
    </svg>
  );
}

/** Placas do chão: topo (losango), faces laterais e sombra deslocada. Coordenadas do topo no plano. */
const PLACAS = [
  { cx: 720, cy: 170, l: 130, a: 64, topo: "#c7aaf2", esq: "#736394", dir: "#9c78c1" },
  { cx: 450, cy: 260, l: 70, a: 34, topo: "#91ddca", esq: "#468b85", dir: "#5eafa0" },
  { cx: 1000, cy: 250, l: 76, a: 36, topo: "#ff9f84", esq: "#a85f52", dir: "#d07c69" },
] as const;

const ALTURA_RELEVO = 26;

function losango({ cx, cy, l, a }: { cx: number; cy: number; l: number; a: number }) {
  return `M${cx - l} ${cy}L${cx} ${cy - a}L${cx + l} ${cy}L${cx} ${cy + a}Z`;
}

/** Fios do chão: entram pelas bordas e chegam ao escudo, sobre a placa central. */
const FIOS_DO_CHAO = [
  "M0 110C190 110 330 250 450 238S640 150 720 134",
  "M1440 90C1250 90 1110 240 1000 226S800 146 720 134",
];

function Chao() {
  return (
    <svg
      className="cena__chao"
      viewBox="0 0 1440 520"
      preserveAspectRatio="xMidYMax slice"
      focusable="false"
    >
      <defs>
        <symbol id="cena-marca" viewBox="0 0 48 48">
          <path
            d="M24 4 40 11v11c0 10-5.3 16.6-16 22C13.3 38.6 8 32 8 22V11Z"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.8"
            strokeLinejoin="round"
          />
          <path
            d="m22 16 3-3.1a5.5 5.5 0 0 1 7.8 7.8l-5 5a5.5 5.5 0 0 1-7.8 0m6 6.3L23 35a5.5 5.5 0 0 1-7.8-7.8l5-5a5.5 5.5 0 0 1 7.8 0"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.6"
            strokeLinecap="round"
          />
        </symbol>
      </defs>

      {/* O desenho fica no alto do chão, logo abaixo do formulário, para aparecer cedo no celular. */}
      {/* 1. Traços: o chão em perspectiva e o contorno das placas, em branco */}
      <g className="cena__traco" stroke="#f6f6f6" fill="none">
        <path
          className="cena__grade"
          d="M720 70 0 470M720 70 360 520M720 70 1080 520M720 70 1440 470M0 280 1440 280"
        />
        {PLACAS.map((p) => (
          <path key={p.cx} d={losango(p)} />
        ))}
        {FIOS_DO_CHAO.map((d) => (
          <Fio key={d} d={d} />
        ))}
        <use href="#cena-marca" x="675" y="40" width="90" height="90" color="#fffaf4" />
      </g>

      {/* 2. Cor: o chão e as placas ganham as cores da cena */}
      <g className="cena__cor">
        <path fill="#392953" d="M0 520V300L720 220 1440 300V520Z" />
        <path fill="#6e4d8e" d="M0 520V360L520 270 900 520Z" />
        <path fill="#f7cc73" d="M240 40l26-14 26 13-25 16ZM1190 30l20-11 21 11-20 12Z" />
        <path
          d="M300 90h24m-12-12v24M1120 130h16m-8-8v16"
          stroke="#fffaf4"
          strokeWidth="1.4"
          opacity=".72"
        />
      </g>

      {/* 3. Relevo: sombra deslocada e faces laterais; o topo das placas sobe */}
      <g className="cena__relevo">
        {PLACAS.map((p) => (
          <g key={p.cx}>
            <path d={losango(p)} fill="#10121b" opacity=".75" transform="translate(16 20)" />
            <path
              d={`M${p.cx - p.l} ${p.cy}L${p.cx} ${p.cy + p.a}V${p.cy + p.a - ALTURA_RELEVO}L${p.cx - p.l} ${p.cy - ALTURA_RELEVO}Z`}
              fill={p.esq}
            />
            <path
              d={`M${p.cx} ${p.cy + p.a}L${p.cx + p.l} ${p.cy}V${p.cy - ALTURA_RELEVO}L${p.cx} ${p.cy + p.a - ALTURA_RELEVO}Z`}
              fill={p.dir}
            />
          </g>
        ))}
      </g>
      <g className="cena__cor">
        <g className="cena__placas">
          {PLACAS.map((p) => (
            <path key={p.cx} d={losango(p)} fill={p.topo} />
          ))}
          <use href="#cena-marca" x="675" y="40" width="90" height="90" color="#fffaf4" />
        </g>
        {FIOS_DO_CHAO.map((d, i) => (
          <Fio key={d} d={d} className={i === 0 ? "cena__fio--ouro" : "cena__fio--menta"} />
        ))}
      </g>
    </svg>
  );
}

/**
 * I8a: fundo da abertura, do MIV "Da dúvida ao sinal". Os traços entram pelas laterais, contornam o
 * formulário e chegam ao chão; com a rolagem, a cena passa por três momentos (traços → cor → relevo)
 * e volta na ordem inversa ao subir. Decorativa: sem autoplay, áudio ou loop, não prende a rolagem
 * e não recebe foco. Com movimento reduzido ou sem rolagem suficiente, mostra o quadro final parado.
 */
export function CenaAbertura() {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const cena = ref.current;
    const chao = cena?.querySelector(".cena__chao");
    if (!cena || !chao) return;
    const reduzido = prefereMenosMovimento();
    let quadroPendente = 0;
    let observador: ResizeObserver | undefined;

    function pintar() {
      quadroPendente = 0;
      if (!cena || !chao) return;
      // Mede pelo chão: ele não gruda na tela, então a posição na página é estável.
      const caixa = chao.getBoundingClientRect();
      aplicar(
        cena,
        calcularCena({
          topoDoChao: caixa.top + window.scrollY,
          alturaDoChao: caixa.height,
          rolagem: window.scrollY,
          alturaJanela: window.innerHeight,
          rolagemMaxima: document.documentElement.scrollHeight - window.innerHeight,
        }),
      );
    }

    function agendar() {
      if (!quadroPendente) quadroPendente = window.requestAnimationFrame(pintar);
    }

    function ligar() {
      window.addEventListener("scroll", agendar, { passive: true });
      window.addEventListener("resize", agendar);
      // A página cresce quando o resultado da análise aparece: recalcula sem esperar a rolagem.
      if (typeof ResizeObserver === "function") {
        observador = new ResizeObserver(agendar);
        observador.observe(document.body);
      }
      pintar();
    }

    function desligar() {
      window.removeEventListener("scroll", agendar);
      window.removeEventListener("resize", agendar);
      observador?.disconnect();
      observador = undefined;
      if (quadroPendente) window.cancelAnimationFrame(quadroPendente);
      quadroPendente = 0;
    }

    function aoMudarPreferencia() {
      desligar();
      if (reduzido?.matches) {
        if (cena) aplicar(cena, QUADRO_FINAL);
      } else {
        ligar();
      }
    }

    aoMudarPreferencia();
    reduzido?.addEventListener("change", aoMudarPreferencia);
    return () => {
      reduzido?.removeEventListener("change", aoMudarPreferencia);
      desligar();
    };
  }, []);

  return (
    <div ref={ref} className="cena" aria-hidden="true">
      <div className="cena__ceu" />
      <Ala lado="esquerda" />
      <Ala lado="direita" />
      <Chao />
    </div>
  );
}
