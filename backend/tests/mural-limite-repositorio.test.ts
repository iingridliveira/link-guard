import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { eq } from "drizzle-orm";
import { migrate } from "drizzle-orm/pglite/migrator";
import { fileURLToPath } from "node:url";
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { criarRepositorio } from "../src/db/repositorio.js";
import { criarRepositorioMural } from "../src/db/mural.js";
import * as schema from "../src/db/schema.js";
import { AVISO_PADRAO, AVISOS_FIXOS } from "../src/mural-conteudo.js";

// S7b, MU-03: o repositório também recusa aviso fora do permitido, não só a rota.

let pg: PGlite;
let db: ReturnType<typeof drizzle<typeof schema>>;

beforeAll(async () => {
  pg = new PGlite();
  db = drizzle(pg, { schema });
  await migrate(db, { migrationsFolder: fileURLToPath(new URL("../drizzle", import.meta.url)) });
});
afterAll(async () => {
  await pg.close();
});

const AGORA = new Date("2026-12-14T12:00:00Z");
const DEPOIS = new Date("2026-12-14T12:15:00Z");

async function analise(
  cliente: string,
  opcoes: { sinaisDeManipulacao?: boolean } = {},
): Promise<string> {
  const a = await criarRepositorio(db).criar(cliente, {
    texto: "x https://golpe.com.br",
    url_analisada: "https://golpe.com.br",
    outras_urls: 0,
    veredito: {
      classificacao: "dangerous",
      confianca: 0.9,
      marca_imitada: null,
      motivos: ["m"],
      recomendacao: "r",
      sinais_de_manipulacao: opcoes.sinaisDeManipulacao ?? false,
    },
    tokens_entrada: 0,
    tokens_saida: 0,
    custo_usd: 0,
    latencia_ms: 0,
    tool_calls: [],
  });
  return a.id;
}

const nova = (cliente: string, analiseId: string, aviso: string) => ({
  clienteId: cliente,
  analiseId,
  dominio: "golpe.com.br",
  marca: null,
  aviso,
  agora: AGORA,
  expiraEm: DEPOIS,
});

describe("MU-03: limite do repositório", () => {
  const mural = () =>
    criarRepositorioMural(db, { marcasPermitidas: new Set(), avisosPermitidos: AVISOS_FIXOS });

  it.each([
    "Aviso livre sem nada",
    "fale com fulano@example.com",
    "CPF 123.456.789-09",
    "ligue 11 91234-5678",
    `${AVISO_PADRAO} Veja https://golpe.com.br/x`,
  ])("MU-03: proposta com aviso fora das strings fixas é recusada: %s", async (aviso) => {
    const c = randomUUID();
    const id = await analise(c);
    expect(await mural().proporPublicacao(nova(c, id, aviso))).toEqual({
      ok: false,
      erro: "dados_invalidos",
    });
  });

  it("MU-03: sem lista de avisos permitidos, ainda recusa PII reconhecível", async () => {
    const solto = criarRepositorioMural(db, { marcasPermitidas: new Set() });
    const c = randomUUID();
    const id = await analise(c);
    expect((await solto.proporPublicacao(nova(c, id, "contato a@b.com"))).ok).toBe(false);
    expect((await solto.proporPublicacao(nova(c, id, "Cuidado com este golpe"))).ok).toBe(true);
  });

  it("MU-03: proposta adulterada no banco não é publicada; é consumida e exige nova prévia", async () => {
    const c = randomUUID();
    const id = await analise(c);
    const r = await mural().proporPublicacao(nova(c, id, AVISO_PADRAO));
    if (!r.ok) throw new Error("esperava proposta");
    await db
      .update(schema.propostasMural)
      .set({ aviso: "ligue (11) 91234-5678 ou escreva a@b.com" })
      .where(eq(schema.propostasMural.id, r.proposta.id));
    const conf = await mural().confirmarPublicacao(c, r.proposta.id, AGORA);
    expect(conf).toEqual({ ok: false, erro: "conteudo_invalido" });
    const pubs = await db.select().from(schema.publicacoesMural);
    expect(pubs.filter((p) => p.analiseId === id)).toHaveLength(0);
    const props = await db.select().from(schema.propostasMural);
    expect(props.filter((p) => p.analiseId === id)).toHaveLength(0);
    // nova prévia limpa publica normalmente
    const de_novo = await mural().proporPublicacao(nova(c, id, AVISO_PADRAO));
    if (!de_novo.ok) throw new Error("esperava proposta");
    expect((await mural().confirmarPublicacao(c, de_novo.proposta.id, AGORA)).ok).toBe(true);
  });

  it.each([
    "1234567.com.br",
    "123-456-789-09.com.br",
    "tel-11-91234-5678.com",
    "meu.github.io",
    "golpe.vercel.app",
    "bit.ly",
    "forms.gle",
    "itau.com.br",
    "pagseguro.uol.com.br",
    "banco-falso.example",
  ])(
    "MU-03/MU-04: proposta com domínio fora da política defensiva é recusada: %s",
    async (dominio) => {
      const c = randomUUID();
      const id = await analise(c);
      expect(await mural().proporPublicacao({ ...nova(c, id, AVISO_PADRAO), dominio })).toEqual({
        ok: false,
        erro: "dados_invalidos",
      });
    },
  );

  it.each([
    "123-456-789-09[.]com[.]br",
    "meu[.]github[.]io",
    "bit[.]ly",
    "itau[.]com[.]br",
    "pagseguro[.]uol[.]com[.]br",
    "banco-falso[.]example",
  ])(
    "MU-03/MU-04: proposta histórica inválida no banco é recusada na confirmação e consumida: %s",
    async (dominioDesarmado) => {
      const c = randomUUID();
      const id = await analise(c);
      const [inserida] = await db
        .insert(schema.propostasMural)
        .values({
          analiseId: id,
          clienteId: c,
          dominioDesarmado,
          marca: null,
          aviso: AVISO_PADRAO,
          criadaEm: AGORA,
          expiraEm: DEPOIS,
        })
        .returning({ id: schema.propostasMural.id });
      if (!inserida) throw new Error("esperava proposta inserida");

      const conf = await mural().confirmarPublicacao(c, inserida.id, AGORA);
      expect(conf).toEqual({ ok: false, erro: "conteudo_invalido" });

      const pubs = await db
        .select()
        .from(schema.publicacoesMural)
        .where(eq(schema.publicacoesMural.analiseId, id));
      expect(pubs).toHaveLength(0);
      const props = await db
        .select()
        .from(schema.propostasMural)
        .where(eq(schema.propostasMural.id, inserida.id));
      expect(props).toHaveLength(0);
    },
  );

  it("MU-01/MU-03: repositório recusa proposta de análise com sinais_de_manipulacao=true e bloqueia proposta preexistente na confirmação", async () => {
    const c = randomUUID();
    const id = await analise(c, { sinaisDeManipulacao: true });

    expect(
      await mural().proporPublicacao({
        ...nova(c, id, AVISO_PADRAO),
        dominio: "golpe-manipulado.com.br",
      }),
    ).toEqual({
      ok: false,
      erro: "dados_invalidos",
    });

    const [preexistente] = await db
      .insert(schema.propostasMural)
      .values({
        analiseId: id,
        clienteId: c,
        dominioDesarmado: "golpe-manipulado[.]com[.]br",
        marca: null,
        aviso: AVISO_PADRAO,
        criadaEm: AGORA,
        expiraEm: DEPOIS,
      })
      .returning({ id: schema.propostasMural.id });
    if (!preexistente) throw new Error("esperava proposta inserida");

    expect(await mural().confirmarPublicacao(c, preexistente.id, AGORA)).toEqual({
      ok: false,
      erro: "conteudo_invalido",
    });
    expect(
      await db
        .select()
        .from(schema.publicacoesMural)
        .where(eq(schema.publicacoesMural.analiseId, id)),
    ).toHaveLength(0);
    expect(
      await db
        .select()
        .from(schema.propostasMural)
        .where(eq(schema.propostasMural.id, preexistente.id)),
    ).toHaveLength(0);
  });
});
