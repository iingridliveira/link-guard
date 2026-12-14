import { criarApiHttp } from "./cliente";
import { criarApiSimulada } from "./simulada";
import type { ApiSite } from "./tipos";

/**
 * VITE_API_SIMULADA=1 usa a API simulada (=vazio ou =banco-fora escolhem o cenário do histórico);
 * senão, o backend em VITE_API_URL (dev: http://localhost:3333).
 */
export function escolherApi(env: ImportMetaEnv = import.meta.env): ApiSite {
  const simulada = env.VITE_API_SIMULADA;
  if (simulada === "1") return criarApiSimulada();
  if (simulada === "vazio" || simulada === "banco-fora")
    return criarApiSimulada({ cenario: simulada });
  return criarApiHttp(env.VITE_API_URL || "http://localhost:3333");
}

/** Mural (I7): desligado por padrão, como no backend (MURAL_HABILITADO). Só "1" liga. */
export function muralHabilitado(env: ImportMetaEnv = import.meta.env): boolean {
  return env.VITE_MURAL_HABILITADO === "1";
}
