import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { eq } from "drizzle-orm";
import { migrate } from "drizzle-orm/pglite/migrator";
import { fileURLToPath } from "node:url";
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { criarRepositorio } from "../src/db/repositorio.js";
import { criarRepositorioMural, type NovaProposta } from "../src/db/mural.js";
import * as schema from "../src/db/schema.js";

let pg: PGlite;
let db: ReturnType<typeof drizzle<typeof schema>>;
let mural: ReturnType<typeof criarRepositorioMural>;
let analises: ReturnType<typeof criarRepositorio>;

const AGORA = new Date("2026-12-14T12:00:00Z");
const DEPOIS = new Date("2026-12-14T13:00:00Z");

beforeAll(async () => {
  pg = new PGlite();
  db = drizzle(pg, { schema });
  await migrate(db, { migrationsFolder: fileURLToPath(new URL("../drizzle", import.meta.url)) });
  mural = criarRepositorioMural(db, { marcasPermitidas: new Set(["Banco X"]) });
  analises = criarRepositorio(db);
});

afterAll(async () => {
  await pg.close();
});

async function novaAnalise(cliente: string): Promise<string> {
  const a = await analises.criar(cliente, {
    texto: "texto bruto com https://banco-falso.example/login?token=abc e 11 91234-5678",
    url_analisada: "https://banco-falso.example/login?token=abc",
    outras_urls: 0,
    veredito: {
      classificacao: "dangerous",
      confianca: 0.9,
      marca_imitada: "Banco X",
      motivos: ["motivo"],
      recomendacao: "NÃ£o clique.",
      sinais_de_manipulacao: true,
    },
    tokens_entrada: 1,
    tokens_saida: 1,
    custo_usd: 0,
    latencia_ms: 1,
    tool_calls: [
      { ordem: 1, tool: "rdap", argumentos: {}, resultado_resumo: "x", ok: true, latencia_ms: 1 },
    ],
  });
  return a.id;
}

let seqDominio = 0;

function proximoDominio(): string {
  seqDominio += 1;
  return `banco-falso-${seqDominio}.com.br`;
}

function dados(
  cliente: string,
  analiseId: string,
  extra: Partial<NovaProposta> = {},
): NovaProposta {
  return {
    clienteId: cliente,
    analiseId,
    dominio: proximoDominio(),
    marca: "Banco X",
    aviso: "Golpe que imita o Banco X.",
    agora: AGORA,
    expiraEm: DEPOIS,
    ...extra,
  };
}

describe("MU-02: proposta privada nÃ£o publica", () => {
  it("MU-02: criar proposta nÃ£o cria publicaÃ§Ã£o e nÃ£o aparece na listagem pÃºblica", async () => {
    const cliente = randomUUID();
    const analiseId = await novaAnalise(cliente);
    const r = await mural.proporPublicacao(dados(cliente, analiseId));
    expect(r.ok).toBe(true);
    expect(await db.select().from(schema.publicacoesMural)).toHaveLength(0);
    expect(await mural.listarPublicas()).toEqual([]);
  });

  it("MU-02: nÃ£o aceita proposta de anÃ¡lise de outro cliente nem de anÃ¡lise inexistente", async () => {
    const dono = randomUUID();
    const analiseId = await novaAnalise(dono);
    const outro = await mural.proporPublicacao(dados(randomUUID(), analiseId));
    expect(outro).toEqual({ ok: false, erro: "analise_nao_encontrada" });
    const inexistente = await mural.proporPublicacao(dados(dono, randomUUID()));
    expect(inexistente).toEqual({ ok: false, erro: "analise_nao_encontrada" });
  });

  it("MU-02: repropor a mesma anÃ¡lise substitui a proposta em vez de duplicar", async () => {
    const cliente = randomUUID();
    const analiseId = await novaAnalise(cliente);
    const a = await mural.proporPublicacao(dados(cliente, analiseId, { aviso: "Primeiro." }));
    const b = await mural.proporPublicacao(dados(cliente, analiseId, { aviso: "Segundo." }));
    expect(a.ok && b.ok).toBe(true);
    const linhas = await db
      .select()
      .from(schema.propostasMural)
      .where(eq(schema.propostasMural.analiseId, analiseId));
    expect(linhas).toHaveLength(1);
    expect(linhas[0]?.aviso).toBe("Segundo.");
  });

  it("MU-02: entradas invÃ¡lidas sÃ£o rejeitadas (domÃ­nio com URL/path, marca fora do catÃ¡logo, aviso vazio)", async () => {
    const cliente = randomUUID();
    const analiseId = await novaAnalise(cliente);
    for (const extra of [
      { dominio: "https://banco-falso.example/login" },
      { dominio: "banco-falso.example/login" },
      { dominio: "banco-falso.example?x=1" },
      { dominio: "user@banco-falso.example" },
      { dominio: "" },
      { marca: "Marca Inventada" },
      { aviso: "   " },
      { aviso: "a".repeat(501) },
    ]) {
      const r = await mural.proporPublicacao(dados(cliente, analiseId, extra));
      expect(r, JSON.stringify(extra)).toEqual({ ok: false, erro: "dados_invalidos" });
    }
    expect(
      await db
        .select()
        .from(schema.propostasMural)
        .where(eq(schema.propostasMural.analiseId, analiseId)),
    ).toHaveLength(0);
  });

  it("MU-02: marca nula Ã© permitida", async () => {
    const cliente = randomUUID();
    const analiseId = await novaAnalise(cliente);
    const r = await mural.proporPublicacao(dados(cliente, analiseId, { marca: null }));
    expect(r.ok).toBe(true);
  });

  it("MU-02: o banco recusa domÃ­nio com URL mesmo se o repositÃ³rio for contornado", async () => {
    const cliente = randomUUID();
    const analiseId = await novaAnalise(cliente);
    await expect(
      db.insert(schema.propostasMural).values({
        analiseId,
        clienteId: cliente,
        dominioDesarmado: "https://x[.]example/login",
        aviso: "ok",
        expiraEm: DEPOIS,
      }),
    ).rejects.toThrow();
    await expect(
      db.insert(schema.propostasMural).values({
        analiseId,
        clienteId: cliente,
        dominioDesarmado: "banco.example",
        aviso: "ok",
        expiraEm: DEPOIS,
      }),
    ).rejects.toThrow();
  });
});

describe("MU-02/MU-04: confirmaÃ§Ã£o consome a proposta e publica", () => {
  it("MU-04: confirma, consome a proposta e expÃµe sÃ³ o DTO pÃºblico desarmado", async () => {
    const cliente = randomUUID();
    const analiseId = await novaAnalise(cliente);
    const p = await mural.proporPublicacao(
      dados(cliente, analiseId, { dominio: "banco-falso-dto.com.br" }),
    );
    if (!p.ok) throw new Error("proposta");
    const c = await mural.confirmarPublicacao(cliente, p.proposta.id, AGORA);
    expect(c.ok).toBe(true);
    if (!c.ok) return;
    expect(Object.keys(c.publicacao).sort()).toEqual([
      "aviso",
      "dominio",
      "id",
      "marca",
      "publicada_em",
    ]);
    expect(c.publicacao.dominio).toBe("banco-falso-dto[.]com[.]br");
    expect(c.publicacao.marca).toBe("Banco X");
    expect(await db.select().from(schema.propostasMural)).not.toContainEqual(
      expect.objectContaining({ id: p.proposta.id }),
    );
    const lista = await mural.listarPublicas();
    expect(lista).toContainEqual(c.publicacao);
  });

  it("MU-04: nada privado vaza no DTO pÃºblico nem na listagem", async () => {
    const cliente = randomUUID();
    const analiseId = await novaAnalise(cliente);
    const p = await mural.proporPublicacao(dados(cliente, analiseId));
    if (!p.ok) throw new Error("proposta");
    await mural.confirmarPublicacao(cliente, p.proposta.id, AGORA);
    const json = JSON.stringify(await mural.listarPublicas());
    for (const proibido of [
      cliente,
      analiseId,
      "token=abc",
      "/login",
      "91234",
      "rdap",
      "https://",
    ]) {
      expect(json).not.toContain(proibido);
    }
  });

  it("MU-02: segunda confirmaÃ§Ã£o da mesma proposta falha (consumo atÃ´mico)", async () => {
    const cliente = randomUUID();
    const analiseId = await novaAnalise(cliente);
    const p = await mural.proporPublicacao(dados(cliente, analiseId));
    if (!p.ok) throw new Error("proposta");
    const [a, b] = await Promise.all([
      mural.confirmarPublicacao(cliente, p.proposta.id, AGORA),
      mural.confirmarPublicacao(cliente, p.proposta.id, AGORA),
    ]);
    expect([a.ok, b.ok].sort()).toEqual([false, true]);
    const linhas = await db
      .select()
      .from(schema.publicacoesMural)
      .where(eq(schema.publicacoesMural.analiseId, analiseId));
    expect(linhas).toHaveLength(1);
  });

  it("MU-02: nÃ£o confirma proposta de outro cliente, expirada ou inexistente", async () => {
    const cliente = randomUUID();
    const analiseId = await novaAnalise(cliente);
    const p = await mural.proporPublicacao(dados(cliente, analiseId));
    if (!p.ok) throw new Error("proposta");
    expect(await mural.confirmarPublicacao(randomUUID(), p.proposta.id, AGORA)).toEqual({
      ok: false,
      erro: "proposta_nao_encontrada",
    });
    expect(
      await mural.confirmarPublicacao(cliente, p.proposta.id, new Date("2026-12-15T00:00:00Z")),
    ).toEqual({
      ok: false,
      erro: "proposta_nao_encontrada",
    });
    expect(await mural.confirmarPublicacao(cliente, randomUUID(), AGORA)).toEqual({
      ok: false,
      erro: "proposta_nao_encontrada",
    });
    // a proposta de outro cliente / expirada nÃ£o foi consumida por engano
    expect(await mural.confirmarPublicacao(cliente, p.proposta.id, AGORA)).toMatchObject({
      ok: true,
    });
  });

  it("MU-02: banco impede duas publicaÃ§Ãµes da mesma anÃ¡lise e a proposta jÃ¡ publicada Ã© recusada", async () => {
    const cliente = randomUUID();
    const analiseId = await novaAnalise(cliente);
    const p = await mural.proporPublicacao(dados(cliente, analiseId));
    if (!p.ok) throw new Error("proposta");
    await mural.confirmarPublicacao(cliente, p.proposta.id, AGORA);
    await expect(
      db.insert(schema.publicacoesMural).values({
        analiseId,
        dominioDesarmado: "x-dup-analise[.]com[.]br",
        aviso: "dup",
        publicadaEm: AGORA,
      }),
    ).rejects.toThrow();
    expect(await mural.proporPublicacao(dados(cliente, analiseId))).toEqual({
      ok: false,
      erro: "ja_publicada",
    });
  });

  it("MU-02: banco impede duas publicações do mesmo domínio (deduplicação atômica) e rejeita nova proposta", async () => {
    const clienteA = randomUUID();
    const clienteB = randomUUID();
    const a1 = await novaAnalise(clienteA);
    const a2 = await novaAnalise(clienteB);
    const a3 = await novaAnalise(clienteB);
    const dominio = "golpe-duplicado.com.br";

    // duas propostas criadas antes de qualquer publicação (corrida concorrente)
    const p1 = await mural.proporPublicacao(dados(clienteA, a1, { dominio }));
    const p2 = await mural.proporPublicacao(dados(clienteB, a2, { dominio }));
    if (!p1.ok || !p2.ok) throw new Error("propostas");

    const [c1, c2] = await Promise.all([
      mural.confirmarPublicacao(clienteA, p1.proposta.id, AGORA),
      mural.confirmarPublicacao(clienteB, p2.proposta.id, AGORA),
    ]);
    const okCount = [c1, c2].filter((r) => r.ok).length;
    const dupCount = [c1, c2].filter((r) => !r.ok && r.erro === "ja_publicada").length;
    expect(okCount).toBe(1);
    expect(dupCount).toBe(1);

    // constraint/índice único no banco impede contorno direto
    await expect(
      db.insert(schema.publicacoesMural).values({
        analiseId: a3,
        dominioDesarmado: "golpe-duplicado[.]com[.]br",
        aviso: "dup direto",
        publicadaEm: AGORA,
      }),
    ).rejects.toThrow();

    // nova proposta para o mesmo domínio já publicado falha com ja_publicada
    expect(await mural.proporPublicacao(dados(clienteB, a3, { dominio }))).toEqual({
      ok: false,
      erro: "ja_publicada",
    });
  });

  it("MU-02: proposta pendente que perde a corrida para publicaÃ§Ã£o existente vira ja_publicada", async () => {
    const cliente = randomUUID();
    const analiseId = await novaAnalise(cliente);
    const p = await mural.proporPublicacao(dados(cliente, analiseId));
    if (!p.ok) throw new Error("proposta");
    // publicaÃ§Ã£o inserida por outro caminho enquanto a proposta continua pendente
    await db.insert(schema.publicacoesMural).values({
      analiseId,
      dominioDesarmado: "x-corrida[.]com[.]br",
      aviso: "outra",
      publicadaEm: AGORA,
    });
    expect(await mural.confirmarPublicacao(cliente, p.proposta.id, AGORA)).toEqual({
      ok: false,
      erro: "ja_publicada",
    });
    expect(
      await db
        .select()
        .from(schema.publicacoesMural)
        .where(eq(schema.publicacoesMural.analiseId, analiseId)),
    ).toHaveLength(1);
  });

  it("MU-04: publicaÃ§Ã£o sobrevive ao apagar a anÃ¡lise, sem o vÃ­nculo; proposta pendente some", async () => {
    const cliente = randomUUID();
    const publicada = await novaAnalise(cliente);
    const pendente = await novaAnalise(cliente);
    const p1 = await mural.proporPublicacao(dados(cliente, publicada));
    const p2 = await mural.proporPublicacao(dados(cliente, pendente));
    if (!p1.ok || !p2.ok) throw new Error("proposta");
    const c = await mural.confirmarPublicacao(cliente, p1.proposta.id, AGORA);
    await analises.apagar(cliente, publicada);
    await analises.apagar(cliente, pendente);
    const lista = await mural.listarPublicas();
    expect(lista.some((l) => c.ok && l.id === c.publicacao.id)).toBe(true);
    expect(
      await db
        .select()
        .from(schema.propostasMural)
        .where(eq(schema.propostasMural.id, p2.proposta.id)),
    ).toHaveLength(0);
  });

  it("MU-04: listagem pÃºblica Ã© mais recente primeiro e limitada", async () => {
    const cliente = randomUUID();
    const ids: string[] = [];
    for (let i = 0; i < 3; i++) {
      const analiseId = await novaAnalise(cliente);
      const p = await mural.proporPublicacao(dados(cliente, analiseId, { aviso: `Aviso ${i}` }));
      if (!p.ok) throw new Error("proposta");
      const c = await mural.confirmarPublicacao(
        cliente,
        p.proposta.id,
        new Date(AGORA.getTime() + i * 1000),
      );
      if (!c.ok) throw new Error("confirmar");
      ids.push(c.publicacao.id);
    }
    const lista = await mural.listarPublicas(2);
    expect(lista.map((l) => l.id)).toEqual([ids[2], ids[1]]);
  });

  it("MU-04: contarPublicacoesDesde conta apenas publicações a partir do instante dado", async () => {
    const antes = new Date("2026-12-14T23:59:59Z");
    const marco = new Date("2026-12-15T00:00:00Z");
    const cliente = randomUUID();
    const a1 = await novaAnalise(cliente);
    const a2 = await novaAnalise(cliente);
    const p1 = await mural.proporPublicacao(
      dados(cliente, a1, { agora: antes, expiraEm: new Date("2026-12-15T01:00:00Z") }),
    );
    const p2 = await mural.proporPublicacao(
      dados(cliente, a2, { agora: marco, expiraEm: new Date("2026-12-15T02:00:00Z") }),
    );
    if (!p1.ok || !p2.ok) throw new Error("propostas");
    expect((await mural.confirmarPublicacao(cliente, p1.proposta.id, antes)).ok).toBe(true);
    expect((await mural.confirmarPublicacao(cliente, p2.proposta.id, marco)).ok).toBe(true);
    expect(await mural.contarPublicacoesDesde(marco)).toBe(1);
  });
});

describe("retenÃ§Ã£o das propostas", () => {
  it("MU-02: remove sÃ³ propostas expiradas", async () => {
    const cliente = randomUUID();
    const a1 = await novaAnalise(cliente);
    const a2 = await novaAnalise(cliente);
    const velha = await mural.proporPublicacao(
      dados(cliente, a1, {
        agora: new Date("2026-12-14T10:00:00Z"),
        expiraEm: new Date("2026-12-14T11:00:00Z"),
      }),
    );
    const viva = await mural.proporPublicacao(dados(cliente, a2));
    if (!velha.ok || !viva.ok) throw new Error("proposta");
    const removidas = await mural.apagarPropostasExpiradas(AGORA);
    expect(removidas).toBeGreaterThanOrEqual(1);
    const restantes = await db.select().from(schema.propostasMural);
    expect(restantes.some((r) => r.id === velha.proposta.id)).toBe(false);
    expect(restantes.some((r) => r.id === viva.proposta.id)).toBe(true);
  });

  it("MU-02: apaga propostas expiradas em lote limitado", async () => {
    await db.delete(schema.propostasMural);
    const cliente = randomUUID();
    for (let i = 0; i < 4; i++) {
      const a = await novaAnalise(cliente);
      const r = await mural.proporPublicacao(
        dados(cliente, a, {
          agora: new Date("2026-12-14T10:00:00Z"),
          expiraEm: new Date(`2026-12-14T11:0${i}:00Z`),
        }),
      );
      expect(r.ok).toBe(true);
    }
    const vivaAnalise = await novaAnalise(cliente);
    const viva = await mural.proporPublicacao(dados(cliente, vivaAnalise));
    if (!viva.ok) throw new Error("proposta viva");

    const primeiroLote = await mural.apagarPropostasExpiradas(AGORA, 2);
    expect(primeiroLote).toBe(2);
    expect(await db.select().from(schema.propostasMural)).toHaveLength(3); // 2 expiradas + 1 viva

    const segundoLote = await mural.apagarPropostasExpiradas(AGORA, 10);
    expect(segundoLote).toBe(2);
    const restantes = await db.select().from(schema.propostasMural);
    expect(restantes.map((r) => r.id)).toEqual([viva.proposta.id]);
  });
});
