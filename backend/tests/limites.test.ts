import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { fileURLToPath } from "node:url";
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "../src/app.js";
import { carregarConfig } from "../src/config.js";
import {
  AnalisadorFalso,
  type Analisador,
  type PedidoAnalise,
  type ResultadoAnalise,
} from "../src/agent/porta.js";
import { criarRepositorio, type Repositorio } from "../src/db/repositorio.js";
import * as schema from "../src/db/schema.js";
import { criarLimitador } from "../src/limites.js";
import { registrarRotasAnalises } from "../src/rotas/analises.js";

let pg: PGlite;
let repo: Repositorio;

beforeAll(async () => {
  pg = new PGlite();
  const db = drizzle(pg, { schema });
  await migrate(db, { migrationsFolder: fileURLToPath(new URL("../drizzle", import.meta.url)) });
  repo = criarRepositorio(db);
});

afterAll(async () => {
  await pg.close();
});

function inicioDoDiaUtc(ms: number): Date {
  return new Date(Math.floor(ms / 86_400_000) * 86_400_000);
}

function espiao(): Analisador & { chamadas: number } {
  const real = new AnalisadorFalso();
  const e = {
    chamadas: 0,
    analisar(p: PedidoAnalise): Promise<ResultadoAnalise> {
      e.chamadas++;
      return real.analisar(p);
    },
  };
  return e;
}

const TEXTO = "Confirme em https://banco-falso.example/login agora";

async function montar(env: Record<string, string>) {
  const config = carregarConfig(env);
  const relogio = { agora: Date.now() };
  const analisador = espiao();
  const app = await buildApp({
    config,
    logger: false,
    registrarRotas: (a) =>
      registrarRotasAnalises(a, {
        repo,
        analisador,
        limitador: criarLimitador({
          limitePorIpMin: config.limitePorIpMin,
          tetoDiario: config.tetoDiario,
          contarDoDia: (desde) => repo.contarDesde(desde),
          agora: () => relogio.agora,
        }),
      }),
  });
  const post = (cliente: string, ip = "10.0.0.1", extras: Record<string, string> = {}) =>
    app.inject({
      method: "POST",
      url: "/api/analises",
      headers: { "x-cliente-id": cliente, ...extras },
      remoteAddress: ip,
      payload: { texto: TEXTO },
    });
  return { app, relogio, analisador, post };
}

describe("limites de uso", () => {
  it("API-07: o 11º pedido do mesmo cliente no minuto recebe 429 com Retry-After; outro cliente não é afetado", async () => {
    const { post } = await montar({ LIMITE_POR_IP_MIN: "1000" });
    const cliente = randomUUID();
    for (let i = 0; i < 10; i++) expect((await post(cliente)).statusCode).toBe(201);
    const res = await post(cliente);
    expect(res.statusCode).toBe(429);
    expect(res.json().erro.codigo).toBe("LIMITE_EXCEDIDO");
    const espera = Number(res.headers["retry-after"]);
    expect(espera).toBeGreaterThan(0);
    expect(espera).toBeLessThanOrEqual(60);
    expect((await post(randomUUID())).statusCode).toBe(201);
  });

  it("API-07: passado um minuto o cliente volta a ser atendido", async () => {
    const { post, relogio } = await montar({ LIMITE_POR_IP_MIN: "1000" });
    const cliente = randomUUID();
    for (let i = 0; i < 10; i++) await post(cliente);
    expect((await post(cliente)).statusCode).toBe(429);
    relogio.agora += 61_000;
    expect((await post(cliente)).statusCode).toBe(201);
  });

  it("API-10: o mesmo IP com X-Cliente-Id novo a cada pedido recebe 429 após LIMITE_POR_IP_MIN, sem chamar o LLM", async () => {
    const { post, analisador } = await montar({ LIMITE_POR_IP_MIN: "3" });
    for (let i = 0; i < 3; i++) expect((await post(randomUUID())).statusCode).toBe(201);
    const res = await post(randomUUID());
    expect(res.statusCode).toBe(429);
    expect(Number(res.headers["retry-after"])).toBeGreaterThan(0);
    expect(analisador.chamadas).toBe(3);
    expect((await post(randomUUID(), "10.0.0.2")).statusCode).toBe(201);
  });

  it("API-10: com o teto diário atingido, outro IP recebe 429 com Retry-After e o LLM não é chamado", async () => {
    const base = await repo.contarDesde(inicioDoDiaUtc(Date.now()));
    const { post, analisador, relogio } = await montar({ TETO_DIARIO: String(base + 2) });
    expect((await post(randomUUID(), "10.0.0.1")).statusCode).toBe(201);
    expect((await post(randomUUID(), "10.0.0.2")).statusCode).toBe(201);
    const res = await post(randomUUID(), "10.0.0.3");
    expect(res.statusCode).toBe(429);
    expect(res.json().erro.codigo).toBe("LIMITE_EXCEDIDO");
    expect(Number(res.headers["retry-after"])).toBeGreaterThan(0);
    expect(analisador.chamadas).toBe(2);
    relogio.agora += 24 * 3600 * 1000; // dia seguinte
    expect((await post(randomUUID(), "10.0.0.3")).statusCode).toBe(201);
  });

  it("API-07: cliente acima do limite em memória é recusado sem consultar o banco", async () => {
    let consultas = 0;
    const limitador = criarLimitador({
      limitePorClienteMin: 1,
      limitePorIpMin: 100,
      tetoDiario: 1000,
      contarDoDia: async () => {
        consultas++;
        return 0;
      },
      agora: () => 1_000_000,
    });
    const cliente = randomUUID();
    await limitador.verificar(cliente, "10.0.0.1");
    expect(consultas).toBe(1);
    await expect(limitador.verificar(cliente, "10.0.0.1")).rejects.toMatchObject({ status: 429 });
    expect(consultas).toBe(1);
    await expect(limitador.verificar(randomUUID(), "10.0.0.1")).resolves.toBeTypeOf("function");
    expect(consultas).toBe(2);
  });

  it("API-07: 15 POSTs simultâneos do mesmo cliente → no máximo 10 criados e 10 chamadas ao LLM", async () => {
    const { post, analisador } = await montar({ LIMITE_POR_IP_MIN: "1000" });
    const cliente = randomUUID();
    const respostas = await Promise.all(Array.from({ length: 15 }, () => post(cliente)));
    const codigos = respostas.map((r) => r.statusCode);
    expect(codigos.filter((c) => c === 201).length).toBeLessThanOrEqual(10);
    expect(codigos.filter((c) => c === 429).length).toBeGreaterThanOrEqual(5);
    expect(analisador.chamadas).toBeLessThanOrEqual(10);
  });

  it("API-10: pedidos simultâneos do mesmo IP não furam LIMITE_POR_IP_MIN", async () => {
    const { post, analisador } = await montar({ LIMITE_POR_IP_MIN: "3" });
    const respostas = await Promise.all(Array.from({ length: 8 }, () => post(randomUUID())));
    expect(respostas.filter((r) => r.statusCode === 201).length).toBeLessThanOrEqual(3);
    expect(analisador.chamadas).toBeLessThanOrEqual(3);
  });

  it("API-10: pedidos simultâneos não furam o teto diário (reservas em memória + banco)", async () => {
    const limitador = criarLimitador({
      limitePorIpMin: 100,
      tetoDiario: 2,
      contarDoDia: async () => {
        await new Promise((r) => setTimeout(r, 5));
        return 0;
      },
      agora: () => 1_000_000,
    });
    const resultados = await Promise.allSettled(
      Array.from({ length: 5 }, () => limitador.verificar(randomUUID(), "10.0.0.1")),
    );
    expect(resultados.filter((r) => r.status === "fulfilled")).toHaveLength(2);
  });

  it("API-10: pedido recusado pelo teto desfaz o registro de cliente e IP; reserva liberada abre vaga", async () => {
    let noBanco = 1;
    const limitador = criarLimitador({
      limitePorClienteMin: 1,
      limitePorIpMin: 1,
      tetoDiario: 1,
      contarDoDia: async () => noBanco,
      agora: () => 1_000_000,
    });
    const cliente = randomUUID();
    await expect(limitador.verificar(cliente, "10.0.0.1")).rejects.toMatchObject({ status: 429 });
    noBanco = 0; // dia virou ou análises apagadas: o registro anterior não pode ter ficado
    const liberar = await limitador.verificar(cliente, "10.0.0.1");
    liberar();
    liberar(); // idempotente
  });

  it("API-10: teto diário com relógio injetado (00:00 UTC simulado)", async () => {
    const DIA = 86_400_000;
    const relogio = { agora: 10 * DIA + 23 * 3_600_000 }; // 23:00 UTC do dia 10
    const desdes: number[] = [];
    const limitador = criarLimitador({
      limitePorIpMin: 100,
      tetoDiario: 1,
      contarDoDia: async (desde) => {
        desdes.push(desde.getTime());
        return relogio.agora < 11 * DIA ? 1 : 0;
      },
      agora: () => relogio.agora,
    });
    const erro = await limitador.verificar(randomUUID(), "10.0.0.1").catch((e: unknown) => e);
    expect(erro).toMatchObject({ status: 429, cabecalhos: { "Retry-After": "3600" } });
    expect(desdes[0]).toBe(10 * DIA);
    relogio.agora = 11 * DIA + 1000;
    await expect(limitador.verificar(randomUUID(), "10.0.0.1")).resolves.toBeTypeOf("function");
    expect(desdes[1]).toBe(11 * DIA);
  });

  it("API-07: só o POST conta; GET não é limitado", async () => {
    const { app, post } = await montar({ LIMITE_POR_IP_MIN: "1000" });
    const cliente = randomUUID();
    for (let i = 0; i < 10; i++) await post(cliente);
    const res = await app.inject({
      method: "GET",
      url: "/api/analises",
      headers: { "x-cliente-id": cliente },
    });
    expect(res.statusCode).toBe(200);
  });

  it("API-10: o teto diário vem do banco (análises desde 00:00 UTC), não de memória", async () => {
    const base = await repo.contarDesde(inicioDoDiaUtc(Date.now()));
    // Duas instâncias do limitador (como após reiniciar o processo) enxergam o mesmo teto.
    const a = await montar({ TETO_DIARIO: String(base + 1) });
    expect((await a.post(randomUUID())).statusCode).toBe(201);
    const b = await montar({ TETO_DIARIO: String(base + 1) });
    expect((await b.post(randomUUID(), "10.0.0.9")).statusCode).toBe(429);
    expect(b.analisador.chamadas).toBe(0);
  });

  it("API-10: com TRUST_PROXY=1 o IP de X-Forwarded-For entra no limite; com 0 é ignorado", async () => {
    const xff = (ip: string) => ({ "x-forwarded-for": ip });
    const com = await montar({ LIMITE_POR_IP_MIN: "2", TRUST_PROXY: "1" });
    expect((await com.post(randomUUID(), "10.0.0.1", xff("203.0.113.5"))).statusCode).toBe(201);
    expect((await com.post(randomUUID(), "10.0.0.1", xff("203.0.113.5"))).statusCode).toBe(201);
    expect((await com.post(randomUUID(), "10.0.0.1", xff("203.0.113.5"))).statusCode).toBe(429);
    expect((await com.post(randomUUID(), "10.0.0.1", xff("203.0.113.6"))).statusCode).toBe(201);

    const sem = await montar({ LIMITE_POR_IP_MIN: "2" });
    expect((await sem.post(randomUUID(), "10.0.0.1", xff("203.0.113.5"))).statusCode).toBe(201);
    expect((await sem.post(randomUUID(), "10.0.0.1", xff("203.0.113.6"))).statusCode).toBe(201);
    expect((await sem.post(randomUUID(), "10.0.0.1", xff("203.0.113.7"))).statusCode).toBe(429);
  });
});
