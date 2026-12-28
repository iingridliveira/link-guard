import { useEffect, useState } from "react";

function segundosAte(ate: number): number {
  return Math.max(0, Math.ceil((ate - Date.now()) / 1000));
}

/** Segundos que faltam até `ate` (ms desde a época), atualizado a cada segundo. */
export function useSegundosRestantes(ate: number): number {
  const [restantes, setRestantes] = useState(() => segundosAte(ate));
  useEffect(() => {
    setRestantes(segundosAte(ate));
    const timer = setInterval(() => {
      const agora = segundosAte(ate);
      setRestantes(agora);
      if (agora === 0) clearInterval(timer);
    }, 1000);
    return () => clearInterval(timer);
  }, [ate]);
  return restantes;
}
