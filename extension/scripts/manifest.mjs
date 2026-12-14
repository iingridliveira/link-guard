// Monta o manifest final da extensão com a permissão de host mínima (I6):
// só a origem da API do Link Guard, nada de <all_urls> nem curinga.

export const URL_API_PRODUCAO = "https://link-guard-backend.onrender.com";
export const URL_API_DEV = "http://localhost:3333";

const LOCAIS = new Set(["localhost", "127.0.0.1"]);

/**
 * Valida a URL da API e devolve só a origem (sem barra final).
 * Fora de localhost exige https; não aceita caminho nem curinga.
 * @param {string} url
 * @returns {string}
 */
export function origemDaApi(url) {
  let u;
  try {
    u = new URL(url);
  } catch {
    throw new Error(`URL da API inválida: ${url}`);
  }
  if (u.protocol !== "https:" && !(u.protocol === "http:" && LOCAIS.has(u.hostname))) {
    throw new Error(`A URL da API precisa usar https (fora de localhost): ${url}`);
  }
  if (u.pathname !== "/" || u.search || u.hash || u.username || u.password) {
    throw new Error(`A URL da API deve ser só a origem, sem caminho: ${url}`);
  }
  if (u.hostname.includes("*")) throw new Error(`A URL da API não aceita curinga: ${url}`);
  return u.origin;
}

/**
 * @param {Record<string, unknown>} base manifest.json versionado
 * @param {string} origem saída de origemDaApi
 * @returns {Record<string, unknown> & { host_permissions: string[] }}
 */
export function gerarManifest(base, origem) {
  return { ...base, host_permissions: [`${origem}/*`] };
}
