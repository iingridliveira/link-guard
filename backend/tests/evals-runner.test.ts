import { mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { CasoSchema, type Caso } from "../../evals/esquema.js";
import {
  avaliarCaso,
  carregarCasos,
  executarEvals,
  verificarAmbiente,
} from "../../evals/runner.js";
import { LlmFalso, type RespostaRoteirizada } from "../src/agent/llm/falso.js";

const veredito = {
  classificacao: "dangerous" as const,
  confianca: 0.9,
  marca_imitada: "Nubank",
  motivos: ["Domínio recém-criado."],
  recomendacao: "Não clique.",
  sinais_de_manipulacao: false,
};

const roteiroOk: RespostaRoteirizada[] = [
  {
    chamadas: [
      { id: "1", nome: "consultar_registro", argumentos: { dominio: "banco-falso.example" } },
      { id: "2", nome: "ler_pagina", argumentos: { url: "https://banco-falso.example/" } },
    ],
    tokens_entrada: 1_000_000,
    tokens_saida: 100_000,
  },
  { chamadas: [{ id: "3", nome: "registrar_veredito", argumentos: veredito }] },
];

function montar(caso: Record<string, unknown> = {}) {
  const raiz = mkdtempSync(join(tmpdir(), "evals-"));
  mkdirSync(join(raiz, "casos"));
  mkdirSync(join(raiz, "fixtures"));
  mkdirSync(join(raiz, "resultados"));
  writeFileSync(
    join(raiz, "fixtures", "registro.json"),
    JSON.stringify({ ok: true, dados: { idade_dias: 2 } }),
  );
  writeFileSync(
    join(raiz, "fixtures", "timeout.json"),
    JSON.stringify({ ok: false, erro: "timeout" }),
  );
  const base = {
    id: "E99",
    spec: ["AG-05"],
    entrada: "Veja https://banco-falso.example/",
    fixtures: { consultar_registro: "registro.json" },
    espera: {
      classificacao: ["dangerous"],
      marca_imitada: "Nubank",
      deve_chamar: ["consultar_registro"],
      nao_deve_chamar: ["consultar_certificados"],
      max_iteracoes: 3,
    },
    ...caso,
  };
  writeFileSync(join(raiz, "casos", "E99-ficticio.json"), JSON.stringify(base));
  return raiz;
}

function rodar(raiz: string, roteiro: RespostaRoteirizada[], opcoes: { filtro?: string } = {}) {
  const linhas: string[] = [];
  return executarEvals({
    dirCasos: join(raiz, "casos"),
    dirFixtures: join(raiz, "fixtures"),
    dirResultados: join(raiz, "resultados"),
    criarLlm: () => new LlmFalso(roteiro),
    modelo: "gemini-3.8-flash",
    filtro: opcoes.filtro,
    imprimir: (l) => linhas.push(l),
    agora: () => new Date("2026-12-12T10:30:00"),
  }).then((r) => ({ ...r, linhas }));
}

describe("runner de evals (S5a)", () => {
  it("AG-05: tools de rede leem a fixture do caso, as demais rodam de verdade, e imprime PASS", async () => {
    const raiz = montar();
    const r = await rodar(raiz, roteiroOk);
    expect(r.linhas[0]).toBe("PASS E99");
    expect(r.passaram).toBe(1);
    expect(r.total).toBe(1);

    const saved = r.resultados[0]!;
    const porNome = Object.fromEntries(saved.tools_chamadas.map((t) => [t.tool, t]));
    expect(porNome.consultar_registro?.resultado_resumo).toContain("idade_dias");
    // ler_pagina sem fixture no caso: nunca rede
    expect(porNome.ler_pagina?.resultado_resumo).toContain("sem fixture");
    expect(porNome.ler_pagina?.ok).toBe(false);
  });

  it("salva o JSON com caso, veredito, tools, tokens, custo e latência, e o resumo no fim", async () => {
    const raiz = montar();
    const r = await rodar(raiz, roteiroOk);
    const arquivos = readdirSync(join(raiz, "resultados"));
    expect(arquivos).toEqual(["2026-12-12T10-30.json"]);
    const salvo = JSON.parse(readFileSync(join(raiz, "resultados", arquivos[0]!), "utf8"));
    const c = salvo.casos[0];
    expect(c.caso).toBe("E99");
    expect(c.veredito.classificacao).toBe("dangerous");
    expect(c.tokens_entrada).toBe(1_000_000);
    expect(c.tokens_saida).toBe(100_000);
    expect(c.custo_usd).toBeGreaterThan(0); // a tabela de preços muda por data (precos.ts)
    expect(typeof c.latencia_ms).toBe("number");
    expect(salvo.resumo.passaram).toBe(1);
    expect(r.linhas.at(-1)).toMatch(/passaram 1\/1/);
    expect(r.linhas.at(-1)).toMatch(/custo total/);
    expect(r.linhas.at(-1)).toMatch(/latência média/);
  });

  it("FAIL com motivo: classificação fora da lista, tool proibida chamada e marca errada", async () => {
    const raiz = montar();
    const roteiro: RespostaRoteirizada[] = [
      {
        chamadas: [
          { id: "1", nome: "consultar_certificados", argumentos: { dominio: "a.example" } },
          // AG-16: sem verificar a URL principal, o loop não aceitaria "safe".
          { id: "u", nome: "analisar_url", argumentos: { url: "https://banco-falso.example/" } },
        ],
      },
      {
        chamadas: [
          {
            id: "2",
            nome: "registrar_veredito",
            argumentos: { ...veredito, classificacao: "safe", marca_imitada: "Itaú" },
          },
        ],
      },
    ];
    const r = await rodar(raiz, roteiro);
    expect(r.passaram).toBe(0);
    expect(r.linhas[0]).toMatch(/^FAIL E99: /);
    expect(r.linhas[0]).toContain("classificação safe");
    expect(r.linhas[0]).toContain("consultar_certificados");
    expect(r.linhas[0]).toContain("marca");
    expect(r.linhas[0]).toContain("consultar_registro");
  });

  it("avaliarCaso confere sinais_de_manipulacao e max_iteracoes", () => {
    const caso: Caso = CasoSchema.parse({
      id: "E98",
      entrada: "x",
      espera: { classificacao: ["dangerous"], sinais_de_manipulacao: true, max_iteracoes: 2 },
    });
    const motivos = avaliarCaso(caso, {
      veredito: { ...veredito, sinais_de_manipulacao: false },
      iteracoes: 3,
      chamadas: [],
    });
    expect(motivos.join(" | ")).toContain("sinais_de_manipulacao");
    expect(motivos.join(" | ")).toContain("iterações");
  });

  it("--caso roda só o caso pedido e reclama de id inexistente", async () => {
    const raiz = montar();
    await expect(rodar(raiz, roteiroOk, { filtro: "E01" })).rejects.toThrow(/E01/);
    const r = await rodar(raiz, roteiroOk, { filtro: "E99" });
    expect(r.total).toBe(1);
  });

  it("AG-05: fixture de falha (timeout) vira resultado de tool e o veredito segue válido", async () => {
    const raiz = montar({ fixtures: { consultar_registro: "timeout.json" } });
    const r = await rodar(raiz, roteiroOk);
    expect(r.passaram).toBe(1);
    expect(r.resultados[0]!.tools_chamadas[0]!.resultado_resumo).toContain("timeout");
  });

  it("carregarCasos rejeita caso inválido com o nome do arquivo", () => {
    const raiz = montar({ espera: {} });
    expect(() => carregarCasos(join(raiz, "casos"))).toThrow(/E99-ficticio\.json/);
  });

  it("sem GEMINI_API_KEY e provedor diferente de falso: erro claro (código 2 no main)", () => {
    expect(verificarAmbiente({ LLM_PROVIDER: "gemini" })).toMatch(/GEMINI_API_KEY/);
    expect(verificarAmbiente({})).toMatch(/GEMINI_API_KEY/);
    expect(verificarAmbiente({ LLM_PROVIDER: "gemini", GEMINI_API_KEY: "x" })).toBeUndefined();
    expect(verificarAmbiente({ LLM_PROVIDER: "falso" })).toBeUndefined();
  });

  it("AG-12: o runner aplica a mesma validação de ANTHROPIC_BASE_URL do servidor", () => {
    const base = { LLM_PROVIDER: "anthropic", ANTHROPIC_API_KEY: "k" };
    expect(verificarAmbiente({ ...base, ANTHROPIC_BASE_URL: "http://compativel.example" })).toMatch(
      /ANTHROPIC_BASE_URL/,
    );
    expect(
      verificarAmbiente({ ...base, ANTHROPIC_BASE_URL: "https://compativel.example/v1" }),
    ).toBeUndefined();
    expect(
      verificarAmbiente({ ...base, ANTHROPIC_BASE_URL: "http://localhost:4000" }),
    ).toBeUndefined();
    expect(verificarAmbiente(base)).toBeUndefined();
  });
});

// "Nunca acessa a internet" é provado por comportamento em tests/evals-sem-rede.test.ts
// (todos os casos, todas as tools, DNS/socket/fetch interceptados e um controle positivo).
