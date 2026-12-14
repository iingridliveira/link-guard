import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { fileURLToPath } from "node:url";
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { MARCAS } from "@link-guard/analyzer";
import { buildApp } from "../src/app.js";
import { carregarConfig } from "../src/config.js";
import { criarRepositorio, type Veredito } from "../src/db/repositorio.js";
import { criarRepositorioMural } from "../src/db/mural.js";
import * as schema from "../src/db/schema.js";
import { registrarRotasMural } from "../src/rotas/mural.js";
import { AVISO_PADRAO, AVISOS_FIXOS, NOMES_MARCAS } from "../src/mural-conteudo.js";

let pg: PGlite;
let db: ReturnType<typeof drizzle<typeof schema>>;
let repo: ReturnType<typeof criarRepositorio>;

beforeAll(async () => {
  pg = new PGlite();
  db = drizzle(pg, { schema });
  await migrate(db, { migrationsFolder: fileURLToPath(new URL("../drizzle", import.meta.url)) });
  repo = criarRepositorio(db);
});
afterAll(async () => {
  await pg.close();
});

const MARCA = MARCAS[0]?.nome ?? "";
const PII = [
  "fulano.secreto@example.com",
  "123.456.789-09",
  "(11) 91234-5678",
  "https://phishing-secreto.com.br/login?token=abc",
  "texto-bruto-secreto",
];

function veredito(extra: Partial<Veredito> = {}): Veredito {
  return {
    classificacao: "dangerous",
    confianca: 0.9,
    marca_imitada: MARCA,
    motivos: [`motivo com ${PII[0]} e ${PII[1]}`],
    recomendacao: `ligue ${PII[2]} ou veja ${PII[3]}`,
    sinais_de_manipulacao: false,
    ...extra,
  };
}

async function novaAnalise(
  cliente: string,
  opcoes: { url?: string; veredito?: Partial<Veredito> } = {},
): Promise<string> {
  const url = opcoes.url ?? "https://login.phishing-secreto.com.br:8443/entrar?token=abc";
  const a = await repo.criar(cliente, {
    texto: `${PII.join(" ")} ${url}`,
    url_analisada: url,
    outras_urls: 0,
    veredito: veredito(opcoes.veredito),
    tokens_entrada: 1,
    tokens_saida: 1,
    custo_usd: 0,
    latencia_ms: 1,
    tool_calls: [],
  });
  return a.id;
}

async function criar(
  opcoes: { habilitado?: boolean; agora?: () => number; limitePorIpMin?: number } = {},
) {
  const config = carregarConfig(opcoes.habilitado === false ? {} : { MURAL_HABILITADO: "true" });
  const mural = criarRepositorioMural(db, {
    marcasPermitidas: NOMES_MARCAS,
    avisosPermitidos: AVISOS_FIXOS,
  });
  return buildApp({
    config,
    logger: false,
    registrarRotas: (app) => {
      app.get("/api/privada", async () => ({ ok: true })); // rota /api/* de controle
    },
    registrarRotasMural: (app) =>
      registrarRotasMural(app, {
        repo,
        mural,
        agora: opcoes.agora,
        limitePorIpMin: opcoes.limitePorIpMin,
      }),
  });
}

type App = Awaited<ReturnType<typeof criar>>;

function propor(app: App, cliente: string | null, corpo: unknown) {
  return app.inject({
    method: "POST",
    url: "/api/mural/propostas",
    headers: cliente ? { "x-cliente-id": cliente } : {},
    payload: corpo as object,
  });
}
function publicar(app: App, cliente: string | null, corpo: unknown) {
  return app.inject({
    method: "POST",
    url: "/api/mural/publicacoes",
    headers: cliente ? { "x-cliente-id": cliente } : {},
    payload: corpo as object,
  });
}
function listar(app: App, cliente?: string) {
  return app.inject({
    method: "GET",
    url: "/api/mural",
    headers: cliente ? { "x-cliente-id": cliente } : {},
  });
}

describe("MU-02: opt-in e isolamento", () => {
  it("MU-02: com MURAL_HABILITADO ausente/false as rotas não existem (404)", async () => {
    expect(carregarConfig({}).muralHabilitado).toBe(false);
    expect(carregarConfig({ MURAL_HABILITADO: "false" }).muralHabilitado).toBe(false);
    const app = await criar({ habilitado: false });
    const cliente = randomUUID();
    const analiseId = await novaAnalise(cliente);
    expect((await listar(app)).statusCode).toBe(404);
    expect((await propor(app, cliente, { analise_id: analiseId })).statusCode).toBe(404);
    expect(
      (await publicar(app, cliente, { proposta_id: randomUUID(), confirmado: true })).statusCode,
    ).toBe(404);
  });

  it("MU-02: valor inválido da flag é recusado na configuração", () => {
    expect(() => carregarConfig({ MURAL_HABILITADO: "talvez" })).toThrow();
  });

  it("MU-04: só GET /api/mural dispensa o X-Cliente-Id; as demais rotas seguem exigindo", async () => {
    const app = await criar();
    expect((await listar(app)).statusCode).toBe(200);
    const sem = await propor(app, null, { analise_id: randomUUID() });
    expect(sem.statusCode).toBe(400);
    expect(sem.json().erro.codigo).toBe("CLIENTE_ID_INVALIDO");
    expect(
      (await publicar(app, null, { proposta_id: randomUUID(), confirmado: true })).statusCode,
    ).toBe(400);
    const analises = await app.inject({ method: "GET", url: "/api/privada" });
    expect(analises.statusCode).toBe(400);
    expect((await app.inject({ method: "POST", url: "/api/mural", payload: {} })).statusCode).toBe(
      404,
    );
    expect((await app.inject({ method: "DELETE", url: "/api/mural" })).statusCode).toBe(404);
  });
});

describe("MU-01: proposta", () => {
  it("MU-01: gera prévia determinística só com dados mínimos, sem PII", async () => {
    const app = await criar();
    const cliente = randomUUID();
    const analiseId = await novaAnalise(cliente);
    const r = await propor(app, cliente, { analise_id: analiseId });
    expect(r.statusCode).toBe(201);
    const corpo = r.json();
    expect(Object.keys(corpo).sort()).toEqual(["expira_em", "previa", "proposta_id"]);
    expect(corpo.previa).toEqual({
      dominio: "phishing-secreto[.]com[.]br",
      marca: MARCA,
      aviso: AVISO_PADRAO,
    });
    const bruto = r.body;
    for (const p of PII) expect(bruto).not.toContain(p);
    expect(bruto).not.toContain(analiseId);
    expect(bruto).not.toContain("8443");
    expect(bruto).not.toContain("login.");
    // determinístico
    const de_novo = await propor(app, cliente, { analise_id: analiseId });
    expect(de_novo.json().previa).toEqual(corpo.previa);
  });

  it("MU-01: marca que não é do catálogo aparece como null", async () => {
    const app = await criar();
    const cliente = randomUUID();
    const id = await novaAnalise(cliente, {
      veredito: { marca_imitada: "Banco Inventado 11 91234-5678" },
    });
    const r = await propor(app, cliente, { analise_id: id });
    expect(r.statusCode).toBe(201);
    expect(r.json().previa.marca).toBeNull();
    expect(r.body).not.toContain("Inventado");
  });

  it("MU-01: só dangerous com confiança >= 0,8", async () => {
    const app = await criar();
    const cliente = randomUUID();
    const casos: Array<[Partial<Veredito>, number]> = [
      [{ classificacao: "safe" }, 422],
      [{ classificacao: "suspicious", confianca: 0.99 }, 422],
      [{ classificacao: "inconclusive" }, 422],
      [{ classificacao: "refused" }, 422],
      [{ confianca: 0.79 }, 422],
      [{ confianca: 0.8 }, 201],
    ];
    for (const [v, status] of casos) {
      const id = await novaAnalise(cliente, { veredito: v });
      const r = await propor(app, cliente, { analise_id: id });
      expect(r.statusCode, JSON.stringify(v)).toBe(status);
      if (status === 422) expect(r.json().erro.codigo).toBe("ANALISE_NAO_ELEGIVEL");
    }
  });

  it("MU-01: URL local, IP ou sem domínio registrável não gera proposta", async () => {
    const app = await criar();
    const cliente = randomUUID();
    for (const url of [
      "http://127.0.0.1/x",
      "http://localhost/x",
      "https://com.br/",
      "http://a.local/",
    ]) {
      const id = await novaAnalise(cliente, { url });
      const r = await propor(app, cliente, { analise_id: id });
      expect(r.statusCode, url).toBe(422);
    }
  });

  it("MU-01: análise de outro cliente ou inexistente = 404 igual", async () => {
    const app = await criar();
    const dono = randomUUID();
    const id = await novaAnalise(dono);
    const outro = await propor(app, randomUUID(), { analise_id: id });
    const inexistente = await propor(app, dono, { analise_id: randomUUID() });
    expect(outro.statusCode).toBe(404);
    expect(inexistente.statusCode).toBe(404);
    expect(outro.json()).toEqual(inexistente.json());
  });

  it.each([
    [{}],
    [{ analise_id: "nao-uuid" }],
    [{ analise_id: randomUUID(), texto: "editado" }],
    [{ analise_id: randomUUID(), aviso: "meu texto" }],
    [{ analise_id: 123 }],
    [null],
    [[]],
  ])("MU-01: corpo inválido %j → 400 CORPO_INVALIDO", async (corpo) => {
    const app = await criar();
    const r = await app.inject({
      method: "POST",
      url: "/api/mural/propostas",
      headers: { "x-cliente-id": randomUUID(), "content-type": "application/json" },
      payload: JSON.stringify(corpo),
    });
    expect(r.statusCode).toBe(400);
    expect(r.json().erro.codigo).toBe("CORPO_INVALIDO");
  });

  it("MU-01: limita gravações por cliente sem afetar a listagem", async () => {
    const app = await criar();
    const cliente = randomUUID();
    const id = await novaAnalise(cliente);
    let ultimo = 0;
    let retry: unknown;
    for (let i = 0; i < 12; i++) {
      const r = await propor(app, cliente, { analise_id: id });
      ultimo = r.statusCode;
      retry = r.headers["retry-after"];
      if (ultimo === 429) break;
    }
    expect(ultimo).toBe(429);
    expect(retry).toBeDefined();
    expect((await listar(app)).statusCode).toBe(200);
  });

  it("MU-01: limita por IP entre clientes diferentes", async () => {
    const app = await criar({ limitePorIpMin: 2 });
    const codigos: number[] = [];
    for (let i = 0; i < 3; i++) {
      const c = randomUUID();
      const id = await novaAnalise(c);
      codigos.push((await propor(app, c, { analise_id: id })).statusCode);
    }
    expect(codigos).toEqual([201, 201, 429]);
  });

  it("MU-01: apaga propostas expiradas ao criar uma nova (cleanup limitado)", async () => {
    const app = await criar();
    const cliente = randomUUID();
    const velha = await novaAnalise(cliente);
    await db.insert(schema.propostasMural).values({
      analiseId: velha,
      clienteId: cliente,
      dominioDesarmado: "velha[.]com[.]br",
      marca: null,
      aviso: AVISO_PADRAO,
      criadaEm: new Date(Date.now() - 7200_000),
      expiraEm: new Date(Date.now() - 3600_000),
    });
    const id = await novaAnalise(cliente);
    expect((await propor(app, cliente, { analise_id: id })).statusCode).toBe(201);
    const restantes = await db.select().from(schema.propostasMural);
    expect(restantes.find((p) => p.analiseId === velha)).toBeUndefined();
  });
});

describe("MU-02/MU-03/MU-04: publicação e listagem", () => {
  it("MU-02: nada é publicado sem confirmação; confirma só com {proposta_id, confirmado:true}", async () => {
    const app = await criar();
    const cliente = randomUUID();
    const id = await novaAnalise(cliente);
    const prop = (await propor(app, cliente, { analise_id: id })).json();
    const antes = (await db.select().from(schema.publicacoesMural)).length;

    for (const corpo of [
      { proposta_id: prop.proposta_id },
      { proposta_id: prop.proposta_id, confirmado: false },
      { proposta_id: prop.proposta_id, confirmado: "true" },
      { proposta_id: prop.proposta_id, confirmado: true, aviso: "outro texto" },
      { proposta_id: prop.proposta_id, confirmado: true, texto: "x" },
      { proposta_id: "nao-uuid", confirmado: true },
      { confirmado: true },
    ]) {
      const r = await publicar(app, cliente, corpo);
      expect(r.statusCode, JSON.stringify(corpo)).toBe(400);
    }
    expect((await db.select().from(schema.publicacoesMural)).length).toBe(antes);

    const ok = await publicar(app, cliente, { proposta_id: prop.proposta_id, confirmado: true });
    expect(ok.statusCode).toBe(201);
    const pub = ok.json();
    expect(Object.keys(pub).sort()).toEqual(["aviso", "dominio", "marca", "publicada_em"]);
    expect({ dominio: pub.dominio, marca: pub.marca, aviso: pub.aviso }).toEqual(prop.previa);
  });

  it("MU-02: só o titular confirma; consumo é único", async () => {
    const app = await criar();
    const dono = randomUUID();
    const id = await novaAnalise(dono);
    const prop = (await propor(app, dono, { analise_id: id })).json();
    const intruso = await publicar(app, randomUUID(), {
      proposta_id: prop.proposta_id,
      confirmado: true,
    });
    expect(intruso.statusCode).toBe(404);
    const primeira = await publicar(app, dono, { proposta_id: prop.proposta_id, confirmado: true });
    const segunda = await publicar(app, dono, { proposta_id: prop.proposta_id, confirmado: true });
    expect(primeira.statusCode).toBe(201);
    expect(segunda.statusCode).toBe(404);
  });

  it("MU-02: confirmações simultâneas publicam uma vez só", async () => {
    const app = await criar();
    const dono = randomUUID();
    const id = await novaAnalise(dono);
    const prop = (await propor(app, dono, { analise_id: id })).json();
    const rs = await Promise.all(
      [1, 2, 3].map(() => publicar(app, dono, { proposta_id: prop.proposta_id, confirmado: true })),
    );
    expect(rs.filter((r) => r.statusCode === 201)).toHaveLength(1);
    const pubs = await db.select().from(schema.publicacoesMural);
    expect(pubs.filter((p) => p.analiseId === id)).toHaveLength(1);
  });

  it("MU-02: proposta expirada não publica", async () => {
    let agora = Date.now();
    const app = await criar({ agora: () => agora });
    const dono = randomUUID();
    const id = await novaAnalise(dono);
    const prop = (await propor(app, dono, { analise_id: id })).json();
    agora += 60 * 60 * 1000; // 1 h depois
    const r = await publicar(app, dono, { proposta_id: prop.proposta_id, confirmado: true });
    expect(r.statusCode).toBe(404);
  });

  it("MU-02: análise já publicada não gera nova proposta (409)", async () => {
    const app = await criar();
    const dono = randomUUID();
    const id = await novaAnalise(dono);
    const prop = (await propor(app, dono, { analise_id: id })).json();
    await publicar(app, dono, { proposta_id: prop.proposta_id, confirmado: true });
    const r = await propor(app, dono, { analise_id: id });
    expect(r.statusCode).toBe(409);
    expect(r.json().erro.codigo).toBe("JA_PUBLICADA");
  });

  it("MU-03: e-mail, CPF, telefone, texto bruto e URL de entrada não vazam em nenhuma resposta", async () => {
    const app = await criar();
    const dono = randomUUID();
    const id = await novaAnalise(dono);
    const r1 = await propor(app, dono, { analise_id: id });
    const prop = r1.json();
    const r2 = await publicar(app, dono, { proposta_id: prop.proposta_id, confirmado: true });
    const r3 = await listar(app);
    const publico = await listar(app, randomUUID());
    for (const r of [r1, r2, r3, publico]) {
      for (const p of PII) expect(r.body).not.toContain(p);
      expect(r.body).not.toContain(id);
      expect(r.body).not.toContain(dono);
      if (r !== r1) expect(r.body).not.toContain(prop.proposta_id);
    }
    const linhas = await db.select().from(schema.publicacoesMural);
    for (const l of linhas) {
      const s = JSON.stringify(l);
      for (const p of PII) expect(s).not.toContain(p);
    }
  });

  it("MU-04: GET público, ordenado, limitado a 50, sem identificadores", async () => {
    const app = await criar({ limitePorIpMin: 100_000 });
    // Esvazia o que outros testes publicaram, para contar com precisão.
    await db.delete(schema.publicacoesMural);
    for (let i = 0; i < 52; i++) {
      const c = randomUUID();
      const id = await novaAnalise(c, { url: `https://golpe${i}.com.br/x` });
      const prop = (await propor(app, c, { analise_id: id })).json();
      const r = await publicar(app, c, { proposta_id: prop.proposta_id, confirmado: true });
      expect(r.statusCode).toBe(201);
    }
    const r = await listar(app);
    expect(r.statusCode).toBe(200);
    const { itens } = r.json() as { itens: Array<Record<string, unknown>> };
    expect(itens).toHaveLength(50);
    for (const item of itens) {
      expect(Object.keys(item).sort()).toEqual(["aviso", "dominio", "marca", "publicada_em"]);
      expect(String(item.dominio)).toContain("[.]");
      expect(String(item.dominio)).not.toContain(".com");
    }
    const datas = itens.map((i) => String(i.publicada_em));
    expect([...datas].sort().reverse()).toEqual(datas);
    expect(Object.keys(r.json())).toEqual(["itens"]);
  });
});
