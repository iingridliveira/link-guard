import { MARCAS } from "@link-guard/analyzer";
import { parse } from "tldts";

// S7b — conteúdo público do mural. Tudo aqui é função pura. O texto publicado NUNCA é derivado de
// texto da análise, do agente ou do usuário: só de uma string fixa, de um domínio registrável
// normalizado e de um nome de marca que existe no catálogo (data/brands.json).

/** Único aviso que o mural aceita (MU-03). Sem pontos entre letras, dígitos, "@" ou esquemas de URL. */
export const AVISO_PADRAO =
  "Link classificado como perigoso pelo Link Guard. Não clique, não informe dados e avise quem recebeu a mensagem.";

export const AVISOS_FIXOS: ReadonlySet<string> = new Set([AVISO_PADRAO]);

/** Nomes exatos do catálogo de marcas. */
export const NOMES_MARCAS: ReadonlySet<string> = new Set(MARCAS.map((m) => m.nome));

const DOMINIOS_OFICIAIS: readonly string[] = MARCAS.flatMap((m) =>
  m.dominios.map((d) => d.toLowerCase()),
);

const HOST = /^[a-z0-9-]+(\.[a-z0-9-]+)+$/;

/** Marca exibida: só o nome exato do catálogo; qualquer outra coisa vira null. */
export function marcaDoCatalogo(marca: string | null): string | null {
  return marca !== null && NOMES_MARCAS.has(marca) ? marca : null;
}

/**
 * Domínio registrável (eTLD+1) de uma URL http(s), em minúsculas e sem ponto final.
 * Devolve null para IP, localhost, sufixo sem domínio, sufixo desconhecido/local (.local, .lan, .example),
 * esquema que não seja http(s) e para domínios oficiais de marcas do catálogo (não difamar o site verdadeiro).
 * Subdomínio, credenciais, porta, path e query nunca saem daqui.
 */
export function dominioRegistravel(url: string): string | null {
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return null;
  }
  if (u.protocol !== "http:" && u.protocol !== "https:") return null;
  const host = u.hostname.toLowerCase().replace(/\.$/, "");
  if (host.length === 0 || host.startsWith("[")) return null; // IPv6
  const r = parse(host, { allowPrivateDomains: true });
  if (r.isIp || !r.domain || !r.publicSuffix) return null;
  if (!r.isIcann && !r.isPrivate) return null;
  const dominio = r.domain;
  if (dominio.length > 253 || !HOST.test(dominio)) return null;
  if (DOMINIOS_OFICIAIS.some((o) => dominio === o || dominio.endsWith(`.${o}`))) return null;
  return dominio;
}

/**
 * MU-03: detector conservador (defesa em profundidade; a garantia real é o aviso fixo).
 * Pega e-mail, URL/domínio, CPF, telefone e qualquer sequência de 7+ dígitos. Não promete achar PII irreconhecível.
 */
export function contemDadosPessoais(texto: string): boolean {
  if (texto.includes("@")) return true;
  if (/:\/\/|www\./i.test(texto)) return true;
  if (/\w\.\w/.test(texto)) return true; // domínio, CPF com pontos, número decimal
  if (/\d(?:[\s().+-]*\d){6,}/.test(texto)) return true;
  return false;
}
