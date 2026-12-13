// EVALS (evals/README.md: "as tools de rede leem fixtures, para o resultado não depender da internet").
// Prova por comportamento, não por lista: roda os casos reais de evals/casos com um LLM que chama TODAS as tools,
// com DNS, sockets e fetch interceptados, e afirma zero acessos à rede. O controle no fim mostra que a interceptação
// pega uma tool de rede de verdade (se o teste não visse a rede, o "zero" não provaria nada).
import net from "node:net";
import { fileURLToPath } from "node:url";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const rede = vi.hoisted(() => ({ dns: [] as string[], conexoes: 0, fetch: 0 }));

vi.mock("node:dns/promises", async (original) => {
  const real = await original<typeof import("node:dns/promises")>();
  const lookup = async (host: string) => {
    rede.dns.push(String(host));
    throw new Error(`rede bloqueada no teste: DNS ${host}`);
  };
  return { ...real, lookup, default: { ...real, lookup } };
});

vi.mock("node:dns", async (original) => {
  const real = await original<typeof import("node:dns")>();
  const lookup = (host: string, ...resto: unknown[]) => {
    rede.dns.push(String(host));
    const cb = resto.find((x) => typeof x === "function") as ((e: Error) => void) | undefined;
    cb?.(new Error(`rede bloqueada no teste: DNS ${host}`));
  };
  return { ...real, lookup, default: { ...real, lookup } };
});

import type { AdaptadorLLM, PedidoLLM, RespostaLLM } from "../src/agent/tipos.js";
import { toolsDoAgente } from "../src/agent/tools/index.js";
import { lerPagina } from "../src/agent/tools/ler_pagina.js";
import { carregarCasos, executarEvals, TOOLS_DE_REDE } from "../../evals/runner.js";

const RAIZ_EVALS = fileURLToPath(new URL("../../evals/", import.meta.url));

/** Na 1ª volta chama todas as tools do agente com argumentos válidos tirados da URL do caso; na 2ª, o veredito. */
class LlmChamaTudo implements AdaptadorLLM {
  private volta = 0;
  async gerar(pedido: PedidoLLM): Promise<RespostaLLM> {
    this.volta++;
    if (this.volta === 1) {
      const texto = pedido.mensagens.find((m) => m.papel === "usuario")?.conteudo ?? "";
      const achada = /https?:\/\/[^\s"<>]+/i.exec(texto)?.[0];
      const url = achada && URL.canParse(achada) ? achada : "https://exemplo-sem-url.test/";
      const dominio = new URL(url).hostname;
      const argumentos: Record<string, Record<string, string>> = {
        analisar_url: { url },
        buscar_marca: { termo: dominio },
        consultar_registro: { dominio },
        consultar_certificados: { dominio },
        ler_pagina: { url },
      };
      return {
        texto: "",
        chamadas: toolsDoAgente.map((t, i) => ({
          id: String(i + 1),
          nome: t.name,
          argumentos: argumentos[t.name] ?? {},
        })),
        tokens_entrada: 0,
        tokens_saida: 0,
      };
    }
    return {
      texto: "",
      chamadas: [
        {
          id: "v",
          nome: "registrar_veredito",
          argumentos: {
            classificacao: "suspicious",
            confianca: 0.5,
            marca_imitada: null,
            motivos: ["teste sem rede"],
            recomendacao: "Confira pelo app oficial.",
            sinais_de_manipulacao: false,
          },
        },
      ],
      tokens_entrada: 0,
      tokens_saida: 0,
    };
  }
}

describe("EVALS: os evals não acessam a internet", () => {
  let fetchOriginal: typeof globalThis.fetch;
  let connectOriginal: typeof net.Socket.prototype.connect;

  beforeEach(() => {
    rede.dns.length = 0;
    rede.conexoes = 0;
    rede.fetch = 0;
    fetchOriginal = globalThis.fetch;
    globalThis.fetch = (async (alvo: unknown) => {
      rede.fetch++;
      throw new Error(`rede bloqueada no teste: fetch ${String(alvo)}`);
    }) as typeof fetch;
    connectOriginal = net.Socket.prototype.connect;
    net.Socket.prototype.connect = function (this: net.Socket) {
      rede.conexoes++;
      throw new Error("rede bloqueada no teste: socket");
    } as typeof net.Socket.prototype.connect;
  });

  afterEach(() => {
    globalThis.fetch = fetchOriginal;
    net.Socket.prototype.connect = connectOriginal;
  });

  it("EVALS: todos os casos, com o LLM chamando todas as tools, fazem zero DNS, zero sockets e zero fetch", async () => {
    const rel = await executarEvals({
      dirCasos: join(RAIZ_EVALS, "casos"),
      dirFixtures: join(RAIZ_EVALS, "fixtures"),
      dirResultados: mkdtempSync(join(tmpdir(), "evals-sem-rede-")),
      criarLlm: () => new LlmChamaTudo(),
      modelo: "falso",
      imprimir: () => {},
    });

    const casos = new Map(carregarCasos(join(RAIZ_EVALS, "casos")).map((c) => [c.id, c]));
    expect(rel.total).toBeGreaterThanOrEqual(8);
    for (const r of rel.resultados) {
      // o caso rodou até o veredito, sem erro de execução
      expect(
        r.motivos.filter((m) => m.startsWith("erro:")),
        r.caso,
      ).toEqual([]);
      const chamadas = r.tools_chamadas.map((t) => t.tool);
      // todas as tools do agente foram executadas neste caso (nada ficou de fora por argumento inválido)
      for (const t of toolsDoAgente) expect(chamadas, `${r.caso}: ${t.name}`).toContain(t.name);
      const fixtures = casos.get(r.caso)?.fixtures ?? {};
      for (const t of r.tools_chamadas) {
        expect(t.resultado_resumo, `${r.caso}: ${t.tool}`).not.toMatch(
          /argumentos inválidos|rede bloqueada/,
        );
        // tool de rede sem fixture no caso devolve "sem fixture", nunca tenta a rede
        if (TOOLS_DE_REDE.includes(t.tool) && !(t.tool in fixtures))
          expect(t.resultado_resumo, `${r.caso}: ${t.tool}`).toMatch(/sem fixture/);
      }
    }
    expect(rede).toEqual({ dns: [], conexoes: 0, fetch: 0 });
  });

  it("EVALS: controle — a mesma interceptação pega uma tool de rede real fora do eval", async () => {
    const r = await lerPagina.executar(
      { url: "https://controle-sem-rede.test/" },
      { signal: AbortSignal.timeout(5000) },
    );
    expect(r.ok).toBe(false);
    expect(rede.dns.length + rede.conexoes + rede.fetch).toBeGreaterThan(0);
  });
});
