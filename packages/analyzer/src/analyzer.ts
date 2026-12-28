/**
 * Core heuristics for detecting fake or suspicious links.
 * Pure functions only — no DOM/browser APIs — so this module is unit-testable
 * in plain Node and reusable from the content script, background worker, and popup.
 */

import { getDomain, getDomainWithoutSuffix, getPublicSuffix, getSubdomain, parse } from "tldts";
import catalogo from "../../../data/brands.json" with { type: "json" };

export type Verdict = "safe" | "suspicious" | "dangerous";

export interface LinkAnalysisResult {
  url: string;
  verdict: Verdict;
  score: number;
  reasons: string[];
  /** Nome da marca do catálogo que o link parece imitar, quando houver. */
  brand?: string;
}

const URL_SHORTENERS = new Set([
  "bit.ly",
  "tinyurl.com",
  "t.co",
  "goo.gl",
  "ow.ly",
  "is.gd",
  "buff.ly",
  "adf.ly",
  "cutt.ly",
  "rebrand.ly",
  "shorturl.at",
  "rb.gy",
]);

const SUSPICIOUS_TLDS = new Set([
  "zip",
  "mov",
  "top",
  "xyz",
  "click",
  "country",
  "gq",
  "tk",
  "ml",
  "cf",
  "work",
  "support",
  "loan",
  "win",
  "review",
]);

/** Marca do catálogo `data/brands.json` (também lido pela tool `buscar_marca` do agente). */
export interface Marca {
  id: string;
  nome: string;
  categoria: string;
  /** O domínio e todos os seus subdomínios são oficiais. */
  dominios: string[];
  /** Nome da marca como aparece em domínios: minúsculo, sem acento, hífen ou ponto. */
  termos: string[];
  /** Palavras comuns (ex.: "caixa") que só indicam a marca junto de uma palavra-isca. */
  termos_com_isca: string[];
  fonte: string;
}

export const MARCAS: readonly Marca[] = catalogo.marcas;

/** Quanto um domínio pode diferir do nome da marca para contar como typosquatting: nomes curtos toleram menos. */
function maxTypoDistance(termo: string): number {
  if (termo.length >= 7) return 2;
  if (termo.length >= 5) return 1;
  return 0;
}

function isOfficialHostname(hostname: string): boolean {
  return MARCAS.some((marca) =>
    marca.dominios.some((d) => hostname === d || hostname.endsWith(`.${d}`)),
  );
}

const CREDENTIAL_KEYWORDS = [
  "login",
  "signin",
  "verify",
  "secure",
  "account",
  "update",
  "confirm",
  "password",
  "wallet",
];

function levenshtein(a: string, b: string): number {
  const dp: number[][] = Array.from({ length: a.length + 1 }, () =>
    new Array(b.length + 1).fill(0),
  );
  for (let i = 0; i <= a.length; i++) dp[i][0] = i;
  for (let j = 0; j <= b.length; j++) dp[0][j] = j;
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      dp[i][j] = Math.min(dp[i - 1][j] + 1, dp[i][j - 1] + 1, dp[i - 1][j - 1] + cost);
    }
  }
  return dp[a.length][b.length];
}

/** Nome registrável sem o sufixo público, pela lista pública de sufixos (itau.com.br → itau, e não com). */
function getRegistrableBase(hostname: string): string {
  return getDomainWithoutSuffix(hostname) ?? hostname;
}

/** Minúsculas e sem o ponto final da forma absoluta do DNS (itau.com.br. → itau.com.br). */
function normalizeHostname(hostname: string): string {
  return hostname.toLowerCase().replace(/\.$/, "");
}

function isIpAddress(hostname: string): boolean {
  const ipv4 = /^(\d{1,3}\.){3}\d{1,3}$/;
  const ipv6 = /^\[?[0-9a-fA-F:]+\]?$/;
  return ipv4.test(hostname) || (hostname.includes(":") && ipv6.test(hostname));
}

// Letras de outros alfabetos que parecem latinas (cirílico e grego). Acentos saem antes, via NFD.
const CONFUSABLES: Record<string, string> = {
  а: "a",
  е: "e",
  о: "o",
  р: "p",
  с: "c",
  у: "y",
  х: "x",
  і: "i",
  ј: "j",
  ѕ: "s",
  һ: "h",
  ԁ: "d",
  ӏ: "l",
  ԛ: "q",
  ԝ: "w",
  к: "k",
  м: "m",
  т: "t",
  α: "a",
  ε: "e",
  ι: "i",
  κ: "k",
  ν: "v",
  ο: "o",
  ρ: "p",
  τ: "t",
  υ: "u",
  χ: "x",
  ω: "w",
  ı: "i",
};

/** Como o domínio "parece" em letras latinas simples: tira acentos e troca letras parecidas (іtaú → itau). */
function toSkeleton(text: string): string {
  return [...text.normalize("NFD").replace(/\p{M}/gu, "")].map((c) => CONFUSABLES[c] ?? c).join("");
}

/** Só letras latinas (com ou sem acento), dígitos, ponto e hífen: IDN como açaí.com.br. */
function isLatinOnly(text: string): boolean {
  return /^[a-z0-9.\-\u00C0-\u024F]+$/.test(text);
}

// Palavras-isca de golpes no Brasil, sem acento (o domínio é comparado já sem acento, hífen e ponto).
const LURE_WORDS = [
  "seguro",
  "seguranca",
  "pix",
  "atualizacao",
  "atualizar",
  "atualiza",
  "regularizar",
  "regularizacao",
  "regulariza",
  "desbloqueio",
  "desbloquear",
  "bloqueio",
  "cadastro",
  "cadastral",
  "recadastramento",
  "resgate",
  "premio",
  "token",
  "validar",
  "validacao",
  "devolucao",
  "restituicao",
  "taxa",
  "pendencia",
  "debito",
  "fatura",
  "boleto",
  "rastreio",
  "entrega",
  "encomenda",
];

function hasMixedScripts(text: string): boolean {
  const hasLatin = /[a-zA-Z]/.test(text);
  const hasCyrillic = /[Ѐ-ӿ]/.test(text);
  const hasGreek = /[Ͱ-Ͽ]/.test(text);
  return hasLatin && (hasCyrillic || hasGreek);
}

// Minimal RFC 3492 Punycode decoder. Browsers/`URL` always normalize
// non-ASCII hostnames to their "xn--" ACE form, so detecting homograph
// attacks requires decoding back to Unicode before comparing scripts.
const PUNY_BASE = 36;
const PUNY_T_MIN = 1;
const PUNY_T_MAX = 26;
const PUNY_SKEW = 38;
const PUNY_DAMP = 700;
const PUNY_INITIAL_BIAS = 72;
const PUNY_INITIAL_N = 128;

function punycodeDecodeDigit(code: number): number {
  if (code - 48 < 10) return code - 22;
  if (code - 65 < 26) return code - 65;
  if (code - 97 < 26) return code - 97;
  throw new Error("invalid punycode digit");
}

function punycodeAdapt(delta: number, numPoints: number, firstTime: boolean): number {
  let d = firstTime ? Math.floor(delta / PUNY_DAMP) : Math.floor(delta / 2);
  d += Math.floor(d / numPoints);
  let k = 0;
  const threshold = Math.floor(((PUNY_BASE - PUNY_T_MIN) * PUNY_T_MAX) / 2);
  while (d > threshold) {
    d = Math.floor(d / (PUNY_BASE - PUNY_T_MIN));
    k += PUNY_BASE;
  }
  return k + Math.floor(((PUNY_BASE - PUNY_T_MIN + 1) * d) / (d + PUNY_SKEW));
}

function punycodeToUnicode(aceLabelWithoutPrefix: string): string {
  let n = PUNY_INITIAL_N;
  let i = 0;
  let bias = PUNY_INITIAL_BIAS;
  const output: number[] = [];

  let basicEnd = aceLabelWithoutPrefix.lastIndexOf("-");
  basicEnd = basicEnd < 0 ? 0 : basicEnd;
  for (let j = 0; j < basicEnd; j++) {
    output.push(aceLabelWithoutPrefix.charCodeAt(j));
  }

  let index = basicEnd > 0 ? basicEnd + 1 : 0;
  const length = aceLabelWithoutPrefix.length;

  while (index < length) {
    const oldi = i;
    let w = 1;
    for (let k = PUNY_BASE; ; k += PUNY_BASE) {
      if (index >= length) throw new Error("invalid punycode input");
      const digit = punycodeDecodeDigit(aceLabelWithoutPrefix.charCodeAt(index++));
      i += digit * w;
      const t = k <= bias ? PUNY_T_MIN : k >= bias + PUNY_T_MAX ? PUNY_T_MAX : k - bias;
      if (digit < t) break;
      w *= PUNY_BASE - t;
    }
    const outLen = output.length + 1;
    bias = punycodeAdapt(i - oldi, outLen, oldi === 0);
    n += Math.floor(i / outLen);
    i %= outLen;
    output.splice(i, 0, n);
    i++;
  }

  return String.fromCodePoint(...output);
}

function decodeHostnameLabels(hostname: string): string {
  return hostname
    .split(".")
    .map((label) => {
      if (!label.startsWith("xn--")) return label;
      try {
        return punycodeToUnicode(label.slice(4));
      } catch {
        return label;
      }
    })
    .join(".");
}

/** Zero-width characters, soft hyphens and similar: the reader sees the text without them. */
const INVISIBLE = /[\p{Cf}\p{Default_Ignorable_Code_Point}]+/gu;

/** Dots that browsers accept as "." in a host name (UTS #46). */
const FULL_WIDTH_DOT = /[\u3002\uff0e\uff61]/gu;

/**
 * Finds the first credible displayed host that disagrees with the actual destination.
 * Reads the text as a person sees it (invisible characters removed) and also with those characters
 * as separators, so they can neither split a domain nor glue it to the next word.
 */
function findDisplayedMismatch(text: string, destination: string): string | undefined {
  const readable = text.replace(FULL_WIDTH_DOT, ".");
  const visible = readable.replace(INVISIBLE, "");
  const found = findMismatchInText(visible, destination);
  if (found !== undefined || visible === readable) return found;
  return findMismatchInText(readable.replace(INVISIBLE, " "), destination);
}

/**
 * An address anywhere in the text: optional scheme plus dotted labels. Whatever surrounds it (":", "/",
 * "#", "...") is just a boundary, so no punctuation glued to the address can hide it.
 */
const ADDRESS =
  /(?:(https?:\/\/)|(?<![\p{L}\p{M}\p{N}-]))([\p{L}\p{M}\p{N}-]+(?:\.[\p{L}\p{M}\p{N}-]+)+)/giu;

/** Port, path, query and fragment: they belong to the address before them and are not read as another. */
const ADDRESS_TAIL = /(?::\d+(?![\p{L}\p{N}]))?(?:[/?#][^\s"'<>|,;()[\]{}*]*)?/uy;

/** DNS limit; also keeps a hostile text with thousands of dots from freezing the page. */
const MAX_HOST_LENGTH = 253;

const WORD = /[\p{L}\p{N}]/u;
const FILE_NAME = /^(?:(?:readme|changelog|contributing|license)\.md|[^.]+\.(?:py|sh))$/i;

function findMismatchInText(rawText: string, destination: string): string | undefined {
  // Browsers read "\" as "/" in http(s) addresses, so it cannot be used to hide the host.
  const text = rawText.replace(/\\/g, "/");
  const address = new RegExp(ADDRESS);
  for (let match = address.exec(text); match; match = address.exec(text)) {
    const scheme = match[1] ?? "";
    const labels = match[2] ?? "";
    const start = match.index;
    const isEmail =
      !scheme && /[\p{L}\p{N}._+-]@$/u.test(text.slice(Math.max(0, start - 2), start));
    if (isEmail) continue;

    const found =
      (scheme && hostWithUserInfo(text, start)) || displayedHost(labels, start + scheme.length);
    if (!found) continue;
    const { hostname, end } = found;

    ADDRESS_TAIL.lastIndex = end;
    const tail = ADDRESS_TAIL.exec(text)?.[0] ?? "";
    const explicit = scheme !== "" || /^www\./i.test(labels);
    if (!explicit && !isOfficialHostname(hostname)) {
      // FP-02: without a clear sign of being an address, it only counts when it is the whole text.
      const alone = !WORD.test(text.slice(0, start)) && !WORD.test(text.slice(end + tail.length));
      if (!alone || (!/\w/.test(tail) && FILE_NAME.test(hostname))) continue;
    }
    if (hostname !== destination && !destination.endsWith(`.${hostname}`)) return hostname;
    address.lastIndex = end + tail.length;
  }
  return undefined;
}

/** "https://user@host": the browser goes to what comes after the "@". */
function hostWithUserInfo(text: string, start: number) {
  const authority = /^https?:\/\/[^\s/?#]*@[^\s/?#]+/i.exec(text.slice(start))?.[0];
  if (!authority || !URL.canParse(authority)) return undefined;
  const hostname = normalizeHostname(new URL(authority).hostname);
  return isRegistrable(hostname) ? { hostname, end: start + authority.length } : undefined;
}

function isRegistrable(hostname: string): boolean {
  const { isIcann, domain } = parse(hostname);
  return Boolean(isIcann && domain);
}

/** Longest valid host at the start of the labels: "paypal.com-entre" and "paypal.com.Entre" show paypal.com. */
function displayedHost(
  labels: string,
  start: number,
): { hostname: string; end: number } | undefined {
  const offset = /^-*/.exec(labels)?.[0].length ?? 0;
  let candidate = labels.slice(offset, offset + MAX_HOST_LENGTH);
  while (candidate.includes(".")) {
    const lastDot = candidate.lastIndexOf(".");
    const last = candidate.slice(lastDot + 1);
    // Only a punycode suffix can contain a hyphen.
    const shown = /^xn--/i.test(last) ? candidate : candidate.replace(/-[^.]*$/, "");
    if (URL.canParse(`https://${shown}`)) {
      const hostname = normalizeHostname(new URL(`https://${shown}`).hostname);
      if (isRegistrable(hostname)) return { hostname, end: start + offset + shown.length };
    }
    candidate = candidate.slice(0, lastDot);
  }
  return undefined;
}

function addReason(
  reasons: string[],
  score: { value: number },
  points: number,
  reason: string,
): void {
  score.value += points;
  reasons.push(reason);
}

function scoreToVerdict(score: number): Verdict {
  if (score >= 50) return "dangerous";
  if (score >= 20) return "suspicious";
  return "safe";
}

/**
 * Analyzes a single link and returns a verdict with the reasons behind it.
 * @param rawUrl The href/URL to analyze.
 * @param linkText Optional visible anchor text, used to detect text/href mismatches.
 */
export function analyzeLink(rawUrl: string, linkText?: string): LinkAnalysisResult {
  const reasons: string[] = [];
  const score = { value: 0 };

  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    addReason(reasons, score, 25, "URL malformada ou inválida");
    return {
      url: rawUrl,
      verdict: scoreToVerdict(score.value),
      score: score.value,
      reasons,
    };
  }

  const hostname = normalizeHostname(parsed.hostname);

  if (parsed.username || parsed.password || rawUrl.includes("@")) {
    // Classic phishing trick: https://real-bank.com@evil.com/ shows a trusted
    // hostname before the "@" while the browser actually navigates to evil.com.
    const atIndexInAuthority = rawUrl.indexOf("@");
    if (atIndexInAuthority !== -1 && atIndexInAuthority < rawUrl.indexOf(hostname)) {
      addReason(
        reasons,
        score,
        50,
        "Contém '@' antes do host real, uma técnica clássica para disfarçar o destino",
      );
    }
  }

  if (parsed.protocol !== "https:") {
    addReason(reasons, score, 5, "Não utiliza HTTPS");
  }

  if (isIpAddress(hostname)) {
    addReason(reasons, score, 30, "Usa um endereço IP em vez de um domínio");
  }

  const decodedHostname = hostname.includes("xn--") ? decodeHostnameLabels(hostname) : hostname;
  const isIdn = decodedHostname !== hostname;
  if (isIdn) {
    if (hasMixedScripts(decodedHostname)) {
      addReason(
        reasons,
        score,
        35,
        "Domínio em punycode contém mistura de alfabetos (ex.: latino e cirílico), sugerindo ataque de homoglifos",
      );
    } else if (isLatinOnly(decodedHostname)) {
      // IDN legítimo (açaí.com.br) não pesa sozinho; se imitar uma marca, a regra de homógrafo pega.
      addReason(
        reasons,
        score,
        5,
        "Domínio com acentos (IDN): confira se é mesmo o endereço que você esperava",
      );
    } else {
      addReason(reasons, score, 20, "Domínio em punycode (pode ocultar caracteres não-latinos)");
    }
  }

  const tld = hostname.split(".").pop() ?? "";
  if (SUSPICIOUS_TLDS.has(tld)) {
    addReason(
      reasons,
      score,
      15,
      `Domínio de nível superior (.${tld}) frequentemente associado a spam/phishing`,
    );
  }

  if (URL_SHORTENERS.has(hostname)) {
    addReason(reasons, score, 10, "Link encurtado, o que oculta o destino real");
  }

  // Só os rótulos antes do domínio registrável: sufixos como .am.gov.br não contam.
  const subdomain = isIpAddress(hostname) ? "" : (getSubdomain(hostname) ?? "");
  const subdomainCount = subdomain === "" ? 0 : subdomain.split(".").length;
  if (subdomainCount > 2) {
    addReason(
      reasons,
      score,
      20,
      "Número excessivo de subdomínios, comum em tentativas de disfarçar o domínio real",
    );
  }

  if (parsed.port && !["80", "443", ""].includes(parsed.port)) {
    addReason(reasons, score, 10, `Usa porta não padrão (${parsed.port})`);
  }

  const isOfficial = isOfficialHostname(hostname);
  let brand: Marca | undefined;

  if (!isOfficial && !isIpAddress(hostname)) {
    // Compara pelo "esqueleto" latino do domínio, para que іtau (cirílico) e itaú contem como itau.
    const skeletonHostname = toSkeleton(decodedHostname);
    const matchBase = getRegistrableBase(skeletonHostname);
    const suffix = getPublicSuffix(skeletonHostname) ?? "";
    const compactName = skeletonHostname
      .slice(0, Math.max(0, skeletonHostname.length - suffix.length))
      .replace(/[.-]/g, "");
    const compactBase = matchBase.replace(/-/g, "");

    // AL-02: letras de outro alfabeto ou acentos imitando uma marca do catálogo.
    if (isIdn) {
      brand = MARCAS.find(
        (marca) =>
          marca.termos.includes(compactBase) ||
          marca.dominios.some((d) => skeletonHostname === d || skeletonHostname.endsWith(`.${d}`)),
      );
      if (brand) {
        addReason(
          reasons,
          score,
          50,
          `Domínio usa letras parecidas (de outro alfabeto ou com acento) para imitar "${brand.nome}" (${brand.dominios[0]}): ataque de homógrafo`,
        );
      }
    }

    if (!brand) {
      brandLoop: for (const marca of MARCAS) {
        for (const termo of marca.termos) {
          const distance = levenshtein(matchBase, termo);
          if (
            distance > 0 &&
            distance <= maxTypoDistance(termo) &&
            matchBase.length >= termo.length - 2
          ) {
            brand = marca;
            addReason(
              reasons,
              score,
              30,
              `Domínio muito parecido com "${marca.dominios[0]}" (possível typosquatting)`,
            );
            break brandLoop;
          }

          if (compactBase.includes(termo)) {
            brand = marca;
            addReason(
              reasons,
              score,
              25,
              `Domínio contém a marca "${marca.nome}" sem ser o domínio oficial (possível personificação)`,
            );
            break brandLoop;
          }
        }
      }
    }

    // AL-04: marca (inclusive palavras comuns como "caixa") junto de palavra-isca, em qualquer parte do domínio.
    const lure = LURE_WORDS.find((isca) => compactName.includes(isca));
    if (lure) {
      const mentions = (marca: Marca) =>
        [...marca.termos, ...marca.termos_com_isca].some((t) => compactName.includes(t));
      const lureBrand = brand && mentions(brand) ? brand : MARCAS.find(mentions);
      if (lureBrand) {
        brand = brand ?? lureBrand;
        addReason(
          reasons,
          score,
          40,
          `Combina a marca "${lureBrand.nome}" com a palavra-isca "${lure}" em domínio que não é da marca`,
        );
      }
    }
  }

  const hasCredentialKeyword = CREDENTIAL_KEYWORDS.some((kw) => hostname.includes(kw));
  if (hasCredentialKeyword && !isOfficial) {
    addReason(
      reasons,
      score,
      15,
      "Domínio contém palavras associadas a roubo de credenciais (login, verify, secure, etc.)",
    );
  }

  if (linkText) {
    const textDomain = findDisplayedMismatch(linkText, hostname);
    if (textDomain) {
      addReason(
        reasons,
        score,
        35,
        `Texto do link exibe "${textDomain}" mas aponta para "${hostname}" (mismatch)`,
      );
    }
  }

  return {
    url: rawUrl,
    verdict: scoreToVerdict(score.value),
    score: score.value,
    reasons,
    ...(brand ? { brand: brand.nome } : {}),
  };
}

export function analyzeLinks(links: Array<{ url: string; text?: string }>): LinkAnalysisResult[] {
  return links.map((link) => analyzeLink(link.url, link.text));
}

/**
 * Resultado de `analyzeUrlForAgent`: só tipos JSON (string, number, boolean, null, arrays),
 * para virar o retorno da tool `analisar_url` do agente sem conversão.
 */
export interface AnaliseUrlParaAgente {
  /** URL analisada, cortada em MAX_URL_PARA_AGENTE caracteres (vai para o contexto do LLM). */
  url: string;
  /** true se `url` foi cortada; a análise sempre usa a URL inteira. */
  url_cortada: boolean;
  /** Host como o navegador usa (IDN em punycode, xn--...); null se a URL for inválida. */
  host: string | null;
  /** Host com os caracteres reais (іtau.com.br), para o modelo enxergar o homógrafo. */
  host_unicode: string | null;
  dominio_registravel: string | null;
  /** O host é de um domínio oficial do catálogo (ou subdomínio dele). */
  dominio_oficial: boolean;
  classificacao: Verdict;
  pontuacao: number;
  motivos: string[];
  marca_imitada: string | null;
  /** Domínios oficiais da marca imitada (vazio se nenhuma). */
  dominios_oficiais_da_marca: string[];
}

/** Tamanho máximo da URL devolvida ao agente (~2 KB). */
export const MAX_URL_PARA_AGENTE = 2048;

/** Analisa uma URL só com as regras locais e devolve um resultado serializável (tool `analisar_url`). Não lança. */
export function analyzeUrlForAgent(url: string): AnaliseUrlParaAgente {
  const resultado = analyzeLink(url);
  let host: string | null;
  try {
    host = normalizeHostname(new URL(url).hostname);
  } catch {
    host = null;
  }
  const marca = resultado.brand ? MARCAS.find((m) => m.nome === resultado.brand) : undefined;
  return {
    url: url.slice(0, MAX_URL_PARA_AGENTE),
    url_cortada: url.length > MAX_URL_PARA_AGENTE,
    host,
    host_unicode: host === null ? null : decodeHostnameLabels(host),
    dominio_registravel: host === null || isIpAddress(host) ? null : getDomain(host),
    dominio_oficial: host !== null && isOfficialHostname(host),
    classificacao: resultado.verdict,
    pontuacao: resultado.score,
    motivos: [...resultado.reasons],
    marca_imitada: marca?.nome ?? null,
    dominios_oficiais_da_marca: marca ? [...marca.dominios] : [],
  };
}

const URL_IN_TEXT = /https?:\/\/[^\s<>"'`]+/gi;

/**
 * URLs http(s) de um texto, na ordem, sem pontuação final colada (API-05).
 * Mesma regra de extrairUrls do backend; o site usa esta para mostrar o link antes da resposta.
 */
export function extractUrls(text: string): string[] {
  return (text.match(URL_IN_TEXT) ?? [])
    .map((u) => u.replace(/[.,;:!?)\]}]+$/, ""))
    .filter((u) => {
      try {
        return new URL(u).hostname.length > 0;
      } catch {
        return false;
      }
    });
}
