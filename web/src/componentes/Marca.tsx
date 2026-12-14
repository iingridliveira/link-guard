/** Símbolo do Link Guard (MIV "Da dúvida ao sinal"): escudo com elos. Decorativo; o nome vem no texto ao lado. */
export function Marca({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 48 48" aria-hidden="true" focusable="false">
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
    </svg>
  );
}
