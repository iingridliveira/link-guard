import { lookup as dnsLookup } from "node:dns/promises";
import { request as httpRequest } from "node:http";
import { request as httpsRequest } from "node:https";
import { isIP } from "node:net";

// Único caminho de rede das tools (AL-09, AG-13): checa o IP resolvido, conecta nesse mesmo IP
// (contra DNS rebinding) e aplica timeout, limite de redirecionamentos e de tamanho.

export const TIMEOUT_MS = 5000;
export const MAX_REDIRECIONAMENTOS = 2;
export const MAX_CORPO_BYTES = 512 * 1024;

export class RedeSeguraErro extends Error {
  constructor(readonly motivo: string) {
    super(motivo);
    this.name = "RedeSeguraErro";
  }
}

export interface OpcoesRedeSegura {
  /** Resolve o nome em todos os IPs. Injetável para testes. */
  resolvedor?: (hostname: string) => Promise<string[]>;
  /** SÓ PARA TESTES: IPs que passam pela checagem (e liberam qualquer porta neles). Nunca use em produção. */
  permitirIpsParaTeste?: string[];
  timeoutMs?: number;
  signal?: AbortSignal;
}

export interface RespostaSegura {
  status: number;
  contentType: string | null;
  urlFinal: string;
  corpo: string;
  truncado: boolean;
}

const resolvedorPadrao = async (hostname: string): Promise<string[]> =>
  (await dnsLookup(hostname, { all: true, verbatim: true })).map((e) => e.address);

function ipv4Bloqueado(partes: number[]): string | null {
  const [a, b] = partes as [number, number, number, number];
  if (a === 0) return "endereço 0.0.0.0";
  if (a === 127) return "endereço de loopback";
  if (a === 10) return "rede privada (10.0.0.0/8)";
  if (a === 172 && b >= 16 && b <= 31) return "rede privada (172.16.0.0/12)";
  if (a === 192 && b === 168) return "rede privada (192.168.0.0/16)";
  if (a === 169 && b === 254) return "endereço de link-local (169.254.0.0/16)";
  if (a === 100 && b >= 64 && b <= 127) return "rede CGNAT (100.64.0.0/10)";
  return null;
}

/** Expande IPv6 em 8 grupos de 16 bits (aceita `::` e sufixo IPv4). */
function expandirIpv6(ip: string): number[] | null {
  let s = ip.toLowerCase().split("%")[0]!;
  const m = s.match(/^(.*:)(\d+)\.(\d+)\.(\d+)\.(\d+)$/);
  if (m) {
    const [x, y, z, w] = [m[2], m[3], m[4], m[5]].map(Number) as [number, number, number, number];
    s = `${m[1]}${((x << 8) | y).toString(16)}:${((z << 8) | w).toString(16)}`;
  }
  const [cabeca, cauda, extra] = s.split("::");
  if (extra !== undefined) return null;
  const g = (t: string | undefined) => (t ? t.split(":") : []);
  const ini = g(cabeca);
  const fim = g(cauda);
  const faltam = 8 - ini.length - fim.length;
  if (cauda === undefined ? ini.length !== 8 : faltam < 1) return null;
  const todos = cauda === undefined ? ini : [...ini, ...Array<string>(faltam).fill("0"), ...fim];
  const nums = todos.map((h) => parseInt(h, 16));
  return nums.length === 8 && nums.every((n) => Number.isInteger(n) && n >= 0 && n <= 0xffff)
    ? nums
    : null;
}

/** Devolve o motivo (pt-BR) se o IP é proibido, ou null se pode. */
export function motivoIpBloqueado(ip: string): string | null {
  const familia = isIP(ip);
  if (familia === 4) return ipv4Bloqueado(ip.split(".").map(Number));
  if (familia === 6) {
    const g = expandirIpv6(ip);
    if (!g) return "endereço IPv6 inválido";
    if (g.every((n) => n === 0)) return "endereço :: (não especificado)";
    if (g.slice(0, 7).every((n) => n === 0) && g[7] === 1) return "endereço de loopback";
    // IPv4 mapeado (::ffff:a.b.c.d) e compatível (::a.b.c.d): vale a regra do IPv4 embutido.
    if (g.slice(0, 5).every((n) => n === 0) && (g[5] === 0xffff || g[5] === 0)) {
      const v4 = [g[6]! >> 8, g[6]! & 255, g[7]! >> 8, g[7]! & 255];
      const motivo = ipv4Bloqueado(v4);
      if (motivo) return `${motivo} (IPv4 dentro de IPv6)`;
      return null;
    }
    if ((g[0]! & 0xffc0) === 0xfe80) return "endereço de link-local (fe80::/10)";
    if ((g[0]! & 0xfe00) === 0xfc00) return "endereço privado (ULA fc00::/7)";
    return null;
  }
  return "endereço IP inválido";
}

async function validarEResolver(url: URL, op: OpcoesRedeSegura): Promise<string> {
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw new RedeSeguraErro(
      `Só links http e https podem ser analisados (recebido: ${url.protocol}).`,
    );
  }
  const hostname = url.hostname
    .replace(/^\[|\]$/g, "")
    .replace(/\.$/, "")
    .toLowerCase();
  if (!hostname) throw new RedeSeguraErro("O link não tem um endereço válido.");
  if (hostname === "localhost" || hostname.endsWith(".localhost")) {
    throw new RedeSeguraErro(
      "O endereço localhost aponta para o próprio servidor e não pode ser acessado.",
    );
  }
  const porta = url.port === "" ? (url.protocol === "https:" ? 443 : 80) : Number(url.port);
  const liberados = op.permitirIpsParaTeste ?? [];

  const ips = isIP(hostname)
    ? [hostname]
    : await (op.resolvedor ?? resolvedorPadrao)(hostname).catch(() => []);
  if (ips.length === 0) throw new RedeSeguraErro("Não foi possível resolver o endereço do link.");

  const todosLiberados = ips.every((ip) => liberados.includes(ip));
  if (!todosLiberados && porta !== 80 && porta !== 443) {
    throw new RedeSeguraErro(`A porta ${porta} não é permitida; só acessamos as portas 80 e 443.`);
  }
  for (const ip of ips) {
    if (liberados.includes(ip)) continue;
    const motivo = motivoIpBloqueado(ip);
    if (motivo)
      throw new RedeSeguraErro(`O link aponta para um endereço não permitido (${motivo}).`);
  }
  return ips[0]!;
}

interface Passo {
  status: number;
  contentType: string | null;
  location: string | null;
  corpo: string;
  truncado: boolean;
}

function requisitar(url: URL, ip: string, signal: AbortSignal): Promise<Passo> {
  return new Promise((resolve, reject) => {
    const req = (url.protocol === "https:" ? httpsRequest : httpRequest)(
      url,
      {
        method: "GET",
        signal,
        headers: {
          "user-agent": "LinkGuard/1.0",
          accept: "text/html,*/*;q=0.5",
          "accept-encoding": "identity",
        },
        // Conexão fixa no IP já checado: nunca consulta o DNS de novo. Host e SNI seguem o nome original.
        lookup: (_h, opts, cb) => {
          const familia = isIP(ip);
          if ((opts as { all?: boolean }).all) {
            (cb as unknown as (e: null, r: Array<{ address: string; family: number }>) => void)(
              null,
              [{ address: ip, family: familia }],
            );
          } else {
            cb(null, ip, familia);
          }
        },
      },
      (res) => {
        const pedacos: Buffer[] = [];
        let total = 0;
        let truncado = false;
        const fechar = () =>
          resolve({
            status: res.statusCode ?? 0,
            contentType: (res.headers["content-type"] as string | undefined) ?? null,
            location: (res.headers.location as string | undefined) ?? null,
            corpo: Buffer.concat(pedacos).toString("utf8"),
            truncado,
          });
        res.on("data", (c: Buffer) => {
          if (truncado) return;
          const resta = MAX_CORPO_BYTES - total;
          if (c.length > resta) {
            pedacos.push(c.subarray(0, resta));
            total = MAX_CORPO_BYTES;
            truncado = true;
            fechar();
            res.destroy();
            return;
          }
          pedacos.push(c);
          total += c.length;
        });
        res.on("end", () => {
          if (!truncado) fechar();
        });
        res.on("error", (e) => {
          if (!truncado) reject(e);
        });
      },
    );
    req.on("error", reject);
    req.end();
  });
}

export async function buscarSeguro(
  urlTexto: string,
  op: OpcoesRedeSegura = {},
): Promise<RespostaSegura> {
  const timeoutMs = op.timeoutMs ?? TIMEOUT_MS;
  const controle = new AbortController();
  const temporizador = setTimeout(
    () => controle.abort(new RedeSeguraErro("Tempo esgotado ao acessar o link.")),
    timeoutMs,
  );
  const aoCancelar = () => controle.abort(new RedeSeguraErro("A consulta foi cancelada."));
  op.signal?.addEventListener("abort", aoCancelar, { once: true });

  try {
    let url: URL;
    try {
      url = new URL(urlTexto);
    } catch {
      throw new RedeSeguraErro("O link não é uma URL válida.");
    }
    for (let redirecionamentos = 0; ; redirecionamentos++) {
      const ip = await validarEResolver(url, op);
      const passo = await requisitar(url, ip, controle.signal);
      if (passo.status >= 300 && passo.status < 400 && passo.location) {
        if (redirecionamentos >= MAX_REDIRECIONAMENTOS) {
          throw new RedeSeguraErro(
            `O link faz mais de ${MAX_REDIRECIONAMENTOS} redirecionamentos.`,
          );
        }
        try {
          url = new URL(passo.location, url);
        } catch {
          throw new RedeSeguraErro("O link redireciona para um endereço inválido.");
        }
        continue;
      }
      return {
        status: passo.status,
        contentType: passo.contentType,
        urlFinal: url.href,
        corpo: passo.corpo,
        truncado: passo.truncado,
      };
    }
  } catch (e) {
    if (e instanceof RedeSeguraErro) throw e;
    if (controle.signal.aborted && controle.signal.reason instanceof RedeSeguraErro)
      throw controle.signal.reason;
    throw new RedeSeguraErro(
      `Falha de rede ao acessar o link (${e instanceof Error ? e.message : "erro desconhecido"}).`,
    );
  } finally {
    clearTimeout(temporizador);
    op.signal?.removeEventListener("abort", aoCancelar);
  }
}
