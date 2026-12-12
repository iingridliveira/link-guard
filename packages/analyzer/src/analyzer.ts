/**
 * Core heuristics for detecting fake or suspicious links.
 * Pure functions only — no DOM/browser APIs — so this module is unit-testable
 * in plain Node and reusable from the content script, background worker, and popup.
 */

import { getDomainWithoutSuffix, getSubdomain } from "tldts";
import catalogo from "../../../data/brands.json" with { type: "json" };

export type Verdict = "safe" | "suspicious" | "dangerous";

export interface LinkAnalysisResult {
  url: string;
  verdict: Verdict;
  score: number;
  reasons: string[];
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

function isIpAddress(hostname: string): boolean {
  const ipv4 = /^(\d{1,3}\.){3}\d{1,3}$/;
  const ipv6 = /^\[?[0-9a-fA-F:]+\]?$/;
  return ipv4.test(hostname) || (hostname.includes(":") && ipv6.test(hostname));
}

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

/** Extracts a bare domain-looking token from arbitrary link text, if present. */
function extractDomainFromText(text: string): string | null {
  const match = text.match(/\b([a-z0-9-]+\.)+[a-z]{2,}\b/i);
  return match ? match[0].toLowerCase() : null;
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

  const hostname = parsed.hostname.toLowerCase();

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

  if (hostname.includes("xn--")) {
    const decodedHostname = decodeHostnameLabels(hostname);
    if (hasMixedScripts(decodedHostname)) {
      addReason(
        reasons,
        score,
        35,
        "Domínio em punycode contém mistura de alfabetos (ex.: latino e cirílico), sugerindo ataque de homoglifos",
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

  const registrableBase = getRegistrableBase(hostname);

  const isOfficial = isOfficialHostname(hostname);

  if (!isOfficial) {
    brandLoop: for (const marca of MARCAS) {
      for (const termo of marca.termos) {
        const distance = levenshtein(registrableBase, termo);
        if (
          distance > 0 &&
          distance <= maxTypoDistance(termo) &&
          registrableBase.length >= termo.length - 2
        ) {
          addReason(
            reasons,
            score,
            30,
            `Domínio muito parecido com "${marca.dominios[0]}" (possível typosquatting)`,
          );
          break brandLoop;
        }

        if (registrableBase.includes(termo)) {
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
    const textDomain = extractDomainFromText(linkText);
    if (textDomain && textDomain !== hostname && !hostname.endsWith(`.${textDomain}`)) {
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
  };
}

export function analyzeLinks(links: Array<{ url: string; text?: string }>): LinkAnalysisResult[] {
  return links.map((link) => analyzeLink(link.url, link.text));
}
