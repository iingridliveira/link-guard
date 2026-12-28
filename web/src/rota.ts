import { useEffect, useState } from "react";

// Navegação por `#` (sem biblioteca de rotas): cada análise ganha um endereço próprio
// e o site continua funcionando como arquivos estáticos.
export type Rota =
  | { tela: "analisar" }
  | { tela: "historico" }
  | { tela: "mural" }
  | { tela: "ajuda" }
  | { tela: "detalhe"; id: string };

export function lerRota(hash: string): Rota {
  if (hash === "#/historico") return { tela: "historico" };
  if (hash === "#/ajuda") return { tela: "ajuda" };
  if (hash === "#/mural") return { tela: "mural" };
  const detalhe = /^#\/analises\/([^/]+)$/.exec(hash);
  if (detalhe) {
    try {
      return { tela: "detalhe", id: decodeURIComponent(detalhe[1]) };
    } catch {
      return { tela: "analisar" }; // %-codificação inválida
    }
  }
  return { tela: "analisar" };
}

export function irPara(hash: string): void {
  window.location.hash = hash;
}

export function useRota(): Rota {
  const [rota, setRota] = useState(() => lerRota(window.location.hash));
  useEffect(() => {
    const aoMudar = () => setRota(lerRota(window.location.hash));
    window.addEventListener("hashchange", aoMudar);
    return () => window.removeEventListener("hashchange", aoMudar);
  }, []);
  return rota;
}
