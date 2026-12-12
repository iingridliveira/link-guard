import { getDomain } from "tldts";
import { z } from "zod";
import {
  buscarSeguro,
  RedeSeguraErro,
  type OpcoesRedeSegura,
  type RespostaSegura,
} from "../rede-segura.js";
import type { Tool } from "../tipos.js";

const MAX_STATUS = 10;
const MAX_TEXTO = 200;
const DIA_MS = 86_400_000;
const HOSTNAME =
  /^(?=.{1,253}$)([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.?$/i;

const Parametros = z.object({
  dominio: z
    .string()
    .min(1)
    .max(253)
    .regex(HOSTNAME, "hostname inválido")
    .describe("Domínio a consultar, sem http:// nem caminho (ex.: banco-seguro.com.br)."),
});

type Buscar = (url: string, op?: OpcoesRedeSegura) => Promise<RespostaSegura>;

export interface DependenciasRegistro {
  buscar?: Buscar;
  /** Relógio injetável para calcular `idade_dias`. */
  agora?: () => Date;
}

interface EntidadeRdap {
  roles?: unknown;
  vcardArray?: unknown;
}

const RdapSchema = z.object({
  status: z.array(z.string()).optional(),
  events: z
    .array(z.object({ eventAction: z.string(), eventDate: z.string() }).partial())
    .optional(),
  entities: z
    .array(z.object({ roles: z.unknown().optional(), vcardArray: z.unknown().optional() }))
    .optional(),
});

function cortar(texto: string): string {
  return texto.length > MAX_TEXTO ? texto.slice(0, MAX_TEXTO) : texto;
}

function nomeDaEntidade(e: EntidadeRdap): string | undefined {
  const cartao = Array.isArray(e.vcardArray) ? (e.vcardArray as unknown[])[1] : undefined;
  if (!Array.isArray(cartao)) return undefined;
  for (const campo of cartao as unknown[]) {
    if (Array.isArray(campo) && campo[0] === "fn" && typeof campo[3] === "string") {
      return cortar(campo[3]);
    }
  }
  return undefined;
}

function evento(eventos: Array<{ eventAction?: string; eventDate?: string }>, acao: string) {
  const data = eventos.find((e) => e.eventAction === acao)?.eventDate;
  return data && !Number.isNaN(Date.parse(data)) ? cortar(data) : undefined;
}

export function criarConsultarRegistro(deps: DependenciasRegistro = {}): Tool<typeof Parametros> {
  const buscar = deps.buscar ?? buscarSeguro;
  const agora = deps.agora ?? (() => new Date());
  return {
    name: "consultar_registro",
    description:
      "Consulta o RDAP do domínio para saber há quanto tempo ele foi registrado e por quem. Use quando a idade do domínio ajudar a decidir (domínio recém-criado é sinal de golpe). Devolve criado_em, idade_dias, atualizado_em, registrador, status ou encontrado:false.",
    parametros: Parametros,
    executar: async ({ dominio }, contexto) => {
      const registravel = getDomain(dominio.replace(/\.$/, ""));
      if (!registravel)
        return { ok: false, erro: "não foi possível determinar o domínio registrável" };
      const url = registravel.endsWith(".br")
        ? `https://rdap.registro.br/domain/${registravel}`
        : `https://rdap.org/domain/${registravel}`;
      let resp: RespostaSegura;
      try {
        resp = await buscar(url, contexto?.signal ? { signal: contexto.signal } : {});
      } catch (e) {
        // RedeSeguraErro traz motivo pronto em pt-BR (ex.: IP bloqueado); outro erro vira mensagem fixa.
        return {
          ok: false,
          erro: e instanceof RedeSeguraErro ? cortar(e.message) : "falha ao consultar o RDAP",
        };
      }
      if (resp.status === 404) return { ok: true, dados: { encontrado: false } };
      if (resp.status < 200 || resp.status >= 300) {
        return { ok: false, erro: `o RDAP respondeu com status ${resp.status}` };
      }
      if (resp.truncado) return { ok: false, erro: "resposta do RDAP grande demais" };
      let rdap: z.infer<typeof RdapSchema>;
      try {
        rdap = RdapSchema.parse(JSON.parse(resp.corpo));
      } catch {
        return { ok: false, erro: "resposta do RDAP não é um JSON válido" };
      }
      const eventos = rdap.events ?? [];
      const criadoEm = evento(eventos, "registration");
      const registrador = (rdap.entities ?? [])
        .filter((e) => Array.isArray(e.roles) && (e.roles as unknown[]).includes("registrar"))
        .map((e) => nomeDaEntidade(e))
        .find((n) => n !== undefined);
      const dados: Record<string, unknown> = { encontrado: true };
      if (criadoEm) {
        dados.criado_em = criadoEm;
        dados.idade_dias = Math.max(
          0,
          Math.floor((agora().getTime() - Date.parse(criadoEm)) / DIA_MS),
        );
      }
      const atualizadoEm = evento(eventos, "last changed");
      if (atualizadoEm) dados.atualizado_em = atualizadoEm;
      if (registrador) dados.registrador = registrador;
      dados.status = (rdap.status ?? []).slice(0, MAX_STATUS).map(cortar);
      return { ok: true, dados };
    },
  };
}

export const consultarRegistro = criarConsultarRegistro();
