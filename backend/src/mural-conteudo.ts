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

/**
 * Encurtadores e plataformas multi-tenant conhecidas fora dos sufixos privados da PSL.
 * Lista intencionalmente pequena e explícita: evita atribuir golpe à plataforma inteira,
 * mas não promete cobrir todos os serviços de hospedagem compartilhada existentes.
 */
export const PLATAFORMAS_NAO_PUBLICAVEIS: ReadonlySet<string> = new Set([
  // encurtadores
  "bit.ly",
  "tinyurl.com",
  "t.co",
  "cutt.ly",
  "is.gd",
  "rb.gy",
  "shorturl.at",
  "rebrand.ly",
  "encurtador.com.br",
  "goo.gl",
  "ow.ly",
  "tiny.cc",
  // formulários, mensageria, páginas/links e compartilhamento multi-tenant
  "forms.gle",
  "t.me",
  "linktr.ee",
  "beacons.ai",
  "canva.site",
  "notion.site",
  "typeform.com",
  "jotform.com",
  "dropbox.com",
  "wetransfer.com",
  "mega.nz",
  "mediafire.com",
  "pastebin.com",
  // hospedagem gratuita/compartilhada (lista não exaustiva)
  "weebly.com",
  "wordpress.com",
  "000webhostapp.com",
]);

const HOST = /^[a-z0-9-]+(\.[a-z0-9-]+)+$/;
const DIGITOS_LONGOS_NO_ROTULO = /\d(?:-*\d){6,}/;

function ehDominioOficial(host: string): boolean {
  return DOMINIOS_OFICIAIS.some((o) => host === o || host.endsWith(`.${o}`));
}

function rotuloComDigitosLongos(host: string): boolean {
  return host.split(".").some((rotulo) => DIGITOS_LONGOS_NO_ROTULO.test(rotulo));
}

/** Marca exibida: só o nome exato do catálogo; qualquer outra coisa vira null. */
export function marcaDoCatalogo(marca: string | null): string | null {
  return marca !== null && NOMES_MARCAS.has(marca) ? marca : null;
}

/**
 * Política defensiva para um host já reduzido (usada na geração da prévia e revalidada no repositório):
 * exige eTLD+1 ICANN (recusa sufixos privados da PSL), bloqueia rótulos com 7+ dígitos (inclusive
 * com hífens), domínios oficiais do catálogo e plataformas/encurtadores conhecidos.
 */
export function dominioPermitidoNoMural(host: string): boolean {
  const normalizado = host.trim().toLowerCase().replace(/\.$/, "");
  if (normalizado.length === 0 || normalizado.length > 253 || !HOST.test(normalizado)) {
    return false;
  }
  if (ehDominioOficial(normalizado)) return false;
  const r = parse(normalizado, { allowPrivateDomains: true });
  if (r.isIp || !r.domain || !r.publicSuffix) return false;
  if (r.isPrivate || !r.isIcann) return false;
  if (r.domain !== normalizado) return false;
  if (rotuloComDigitosLongos(normalizado)) return false;
  if (PLATAFORMAS_NAO_PUBLICAVEIS.has(normalizado)) return false;
  return true;
}

/**
 * Domínio registrável (eTLD+1) de uma URL http(s), em minúsculas e sem ponto final.
 * Devolve null para IP, localhost, sufixo sem domínio, sufixo privado da PSL ou desconhecido/local
 * (.local, .lan, .example), esquema que não seja http(s), rótulo com sequência longa de dígitos,
 * plataformas/encurtadores conhecidos e domínios oficiais (no host original e na forma reduzida).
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
  if (ehDominioOficial(host)) return null;
  const r = parse(host, { allowPrivateDomains: true });
  if (r.isIp || !r.domain || !r.publicSuffix) return null;
  if (r.isPrivate || !r.isIcann) return null;
  const dominio = r.domain;
  if (!dominioPermitidoNoMural(dominio)) return null;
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
