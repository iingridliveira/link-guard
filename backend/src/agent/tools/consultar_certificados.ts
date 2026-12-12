import { z } from "zod";
import { buscarSeguro, type OpcoesRedeSegura, type RespostaSegura } from "../rede-segura.js";
import type { Tool } from "../tipos.js";

const MAX_EMISSORES = 5;
const MAX_NOME = 100;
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

export interface DependenciasCertificados {
  buscar?: Buscar;
  /** Relógio injetável para calcular `dias_desde_primeiro`. */
  agora?: () => Date;
}

const Entrada = z.object({
  not_before: z.string().optional(),
  issuer_name: z.string().optional(),
});
type Entrada = z.infer<typeof Entrada>;

function cortar(texto: string): string {
  return texto.length > MAX_NOME ? texto.slice(0, MAX_NOME) : texto;
}

/** crt.sh devolve datas sem fuso (UTC): normaliza para ISO com `Z`. */
function paraMs(data: string): number {
  const iso = /(Z|[+-]\d{2}:?\d{2})$/i.test(data) ? data : `${data}Z`;
  return Date.parse(iso);
}

/** Lista de objetos planos; se o corpo foi cortado no meio, aproveita as entradas completas. */
function lerEntradas(corpo: string, truncado: boolean): Entrada[] | undefined {
  const candidatos = [corpo];
  if (truncado) {
    const fim = corpo.lastIndexOf("}");
    if (fim >= 0) candidatos.push(`${corpo.slice(0, fim + 1)}]`);
  }
  for (const texto of candidatos) {
    try {
      const json: unknown = JSON.parse(texto);
      if (!Array.isArray(json)) return undefined;
      return json.flatMap((item) => {
        const r = Entrada.safeParse(item);
        return r.success ? [r.data] : [];
      });
    } catch {
      // tenta o próximo candidato
    }
  }
  return undefined;
}

export function criarConsultarCertificados(
  deps: DependenciasCertificados = {},
): Tool<typeof Parametros> {
  const buscar = deps.buscar ?? buscarSeguro;
  const agora = deps.agora ?? (() => new Date());
  return {
    name: "consultar_certificados",
    description:
      "Consulta o crt.sh (Certificate Transparency) para saber quando os primeiros certificados TLS do domínio foram emitidos. Use quando a idade do domínio ajudar a decidir (certificado recém-emitido é sinal de golpe). Devolve total, primeiro_emitido_em, ultimo_emitido_em, dias_desde_primeiro, emissores e truncado.",
    parametros: Parametros,
    executar: async ({ dominio }, contexto) => {
      const url = `https://crt.sh/?q=${encodeURIComponent(dominio.replace(/\.$/, ""))}&output=json`;
      let resp: RespostaSegura;
      try {
        resp = await buscar(url, contexto?.signal ? { signal: contexto.signal } : {});
      } catch {
        return { ok: false, erro: "crt.sh indisponível" };
      }
      if (resp.status < 200 || resp.status >= 300) {
        return { ok: false, erro: "crt.sh indisponível" };
      }
      const entradas = lerEntradas(resp.corpo, resp.truncado);
      if (!entradas) return { ok: false, erro: "resposta do crt.sh não é um JSON válido" };

      const datas = entradas
        .map((e) => (e.not_before ? paraMs(e.not_before) : Number.NaN))
        .filter((ms) => !Number.isNaN(ms));
      const emissores = [
        ...new Set(entradas.flatMap((e) => (e.issuer_name ? [cortar(e.issuer_name)] : []))),
      ].slice(0, MAX_EMISSORES);

      const dados: Record<string, unknown> = { total: entradas.length };
      if (datas.length > 0 && resp.truncado) {
        // Resposta cortada em 512 KB: o trecho lido não contém o histórico todo, então a data do primeiro
        // certificado não é confiável (um domínio antigo pareceria novo). Só o total mínimo é informado.
        dados.historico_incompleto = true;
        dados.aviso =
          "histórico de certificados incompleto: não use a data do primeiro certificado como evidência";
      } else if (datas.length > 0) {
        const primeiro = Math.min(...datas);
        const ultimo = Math.max(...datas);
        dados.primeiro_emitido_em = new Date(primeiro).toISOString();
        dados.ultimo_emitido_em = new Date(ultimo).toISOString();
        dados.dias_desde_primeiro = Math.max(
          0,
          Math.floor((agora().getTime() - primeiro) / DIA_MS),
        );
      }
      dados.emissores = emissores;
      dados.truncado = resp.truncado;
      return { ok: true, dados };
    },
  };
}

export const consultarCertificados = criarConsultarCertificados();
