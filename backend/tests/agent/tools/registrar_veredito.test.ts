import { describe, expect, it } from "vitest";
import { registrarVeredito } from "../../../src/agent/tools/registrar_veredito.js";

const VEREDITO = {
  classificacao: "dangerous" as const,
  confianca: 0.9,
  marca_imitada: "Itaú",
  motivos: ["Domínio imita o banco."],
  recomendacao: "Não clique no link.",
  sinais_de_manipulacao: false,
};

describe("registrar_veredito", () => {
  it("AG-04: tem name, description e schema de parâmetros", () => {
    expect(registrarVeredito.name).toBe("registrar_veredito");
    expect(registrarVeredito.description.length).toBeGreaterThan(10);
    expect(registrarVeredito.parametros.safeParse(VEREDITO).success).toBe(true);
  });

  it("AG-04: rejeita veredito inválido antes de executar", () => {
    const { parametros } = registrarVeredito;
    expect(parametros.safeParse({ ...VEREDITO, motivos: [] }).success).toBe(false);
    expect(parametros.safeParse({ ...VEREDITO, confianca: 2 }).success).toBe(false);
    expect(parametros.safeParse({ ...VEREDITO, classificacao: "x" }).success).toBe(false);
  });

  it("AG-06: devolve o veredito registrado", async () => {
    const r = await registrarVeredito.executar(VEREDITO);
    expect(r).toEqual({ ok: true, dados: VEREDITO });
  });
});
