import { useEffect, useRef } from "react";
import { QUADRO_FINAL, calcularCena, type QuadroCena } from "./cena";

const CONSULTA_REDUZIDO = "(prefers-reduced-motion: reduce)";

function aplicar(elemento: HTMLElement, quadro: QuadroCena) {
  elemento.style.setProperty("--revelar", String(quadro.revelar));
  elemento.style.setProperty("--tracado", String(quadro.tracado));
  elemento.style.setProperty("--profundidade", `${quadro.profundidade}px`);
}

function prefereMenosMovimento(): MediaQueryList | undefined {
  return typeof window.matchMedia === "function" ? window.matchMedia(CONSULTA_REDUZIDO) : undefined;
}

/**
 * I8a: cena de abertura do MIV "Da dúvida ao sinal". Um fio em traços claros encontra o escudo
 * e, conforme a pessoa rola a página, a cena ganha cor e relevo; ao subir, volta aos traços.
 * Decorativa: sem autoplay, sem áudio, sem loop, não prende a rolagem e não recebe foco.
 * Com movimento reduzido, mostra o quadro final parado.
 */
export function CenaAbertura() {
  const ref = useRef<HTMLElement>(null);

  useEffect(() => {
    const cena = ref.current;
    if (!cena) return;
    const reduzido = prefereMenosMovimento();
    let quadroPendente = 0;

    function pintar() {
      quadroPendente = 0;
      if (!cena) return;
      const raiz = document.documentElement;
      aplicar(
        cena,
        calcularCena({
          topoDaCena: cena.getBoundingClientRect().top + window.scrollY,
          rolagem: window.scrollY,
          alturaJanela: window.innerHeight,
          rolagemMaxima: raiz.scrollHeight - window.innerHeight,
        }),
      );
    }

    function agendar() {
      if (!quadroPendente) quadroPendente = window.requestAnimationFrame(pintar);
    }

    function ligar() {
      window.addEventListener("scroll", agendar, { passive: true });
      window.addEventListener("resize", agendar);
      pintar();
    }

    function desligar() {
      window.removeEventListener("scroll", agendar);
      window.removeEventListener("resize", agendar);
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
    <figure ref={ref} className="cena" aria-hidden="true">
      <svg viewBox="0 0 640 450" focusable="false">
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
          <pattern id="cena-pontos" width="19" height="19" patternUnits="userSpaceOnUse">
            <circle cx="1" cy="1" r=".8" fill="#9e83ac" opacity=".45" />
          </pattern>
          <linearGradient id="cena-ceu" x2="0" y2="1">
            <stop stopColor="#292039" />
            <stop offset="1" stopColor="#171322" />
          </linearGradient>
        </defs>

        <path fill="#171717" d="M0 0h640v450H0z" />

        {/* Quadro final: placas coloridas com sombras deslocadas */}
        <g className="cena__cor">
          <path fill="url(#cena-ceu)" d="M0 0h640v450H0z" />
          <path fill="url(#cena-pontos)" d="M0 0h640v450H0z" />
          <ellipse cx="420" cy="302" rx="193" ry="59" fill="#100d19" opacity=".8" />
          <path fill="#6e4d8e" d="M0 361 186 275l159 57-146 118H0Z" />
          <path fill="#392953" d="m174 450 171-118 162-11 133 46v83Z" />
          <g className="cena__placas">
            <path d="m317 182 113-63 117 58-112 66Z" fill="#7960a0" transform="translate(0 25)" />
            <path d="m317 182 118 61v25l-118-62Z" fill="#736394" />
            <path d="m435 243 112-66v27l-112 64Z" fill="#9c78c1" />
            <path d="m317 182 113-63 117 58-112 66Z" fill="#c7aaf2" />
            <path d="m366 153 66-37 60 32-59 35Z" fill="#ff9f84" transform="translate(0 42)" />
            <path d="m102 235 65-36 79 39-63 38Z" fill="#10121b" transform="translate(0 20)" />
            <path d="m102 235 81 41v15l-81-41Z" fill="#468b85" />
            <path d="m183 276 63-38v14l-63 39Z" fill="#5eafa0" />
            <path d="m102 235 65-36 79 39-63 38Z" fill="#91ddca" />
            <path d="M553 85l29-16 29 15-28 18Z" fill="#f7cc73" />
            <path d="m67 129 21-13 24 12-21 13Z" fill="#ff9f84" />
          </g>
          <path
            d="M18 318c112-10 67-92 145-88 77 3 87 105 155 53 42-31 42-86 108-111"
            fill="none"
            stroke="#f7cc73"
            strokeWidth="3"
            strokeLinecap="round"
          />
          <use href="#cena-marca" x="385" y="76" width="91" height="91" color="#fffaf4" />
          <circle cx="19" cy="318" r="5" fill="#f7cc73" />
          <path
            d="M545 122h28m-14-14v28M252 118h16m-8-8v16M82 301h16m-8-8v16"
            stroke="#fffaf4"
            strokeWidth="1.2"
            opacity=".72"
          />
        </g>

        {/* Primeiro quadro: traços claros sobre o escuro */}
        <g className="cena__traco" fill="none" stroke="#f6f6f6" strokeWidth="1.25">
          <path
            d="M0 382 409 185 640 225M0 430l409-245 231 90M164 450l245-265 231 140M311 450l98-265 231 188M0 350l409-165 231-16"
            opacity=".35"
          />
          <path d="m317 182 113-63 117 58-112 66Zm-215 53 65-36 79 39-63 38Z" />
          <path
            className="cena__fio"
            strokeWidth="3"
            strokeLinecap="round"
            d="M18 318c112-10 67-92 145-88 77 3 87 105 155 53 42-31 42-86 108-111"
          />
          <use href="#cena-marca" x="385" y="76" width="91" height="91" color="#fffaf4" />
          <circle cx="19" cy="318" r="5" fill="#fffaf4" />
          <path d="M545 122h28m-14-14v28M252 118h16m-8-8v16M82 301h16m-8-8v16" />
        </g>
      </svg>
    </figure>
  );
}
