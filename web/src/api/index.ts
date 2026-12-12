import { criarApiHttp } from "./cliente";
import { criarApiSimulada } from "./simulada";
import type { ApiAnalises } from "./tipos";

/** VITE_API_SIMULADA=1 usa a API simulada; senão, o backend em VITE_API_URL (dev: http://localhost:3333). */
export function escolherApi(env: ImportMetaEnv = import.meta.env): ApiAnalises {
  if (env.VITE_API_SIMULADA === "1") return criarApiSimulada();
  return criarApiHttp(env.VITE_API_URL || "http://localhost:3333");
}
