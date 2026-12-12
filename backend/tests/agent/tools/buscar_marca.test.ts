import { describe, expect, it } from "vitest";
import { buscarMarca } from "../../../src/agent/tools/buscar_marca.js";

describe("buscar_marca", () => {
  it("AG-04: tem definição e rejeita argumento inválido", () => {
    expect(buscarMarca.name).toBe("buscar_marca");
    expect(buscarMarca.parametros.safeParse({}).success).toBe(false);
    expect(buscarMarca.parametros.safeParse({ termo: "" }).success).toBe(false);
    expect(buscarMarca.parametros.safeParse({ termo: "a".repeat(101) }).success).toBe(false);
  });

  it("AG-04: acha marca por nome, sem acento nem caixa", async () => {
    const r = await buscarMarca.executar({ termo: "ITAU" });
    expect(r.ok).toBe(true);
    if (r.ok) {
      const d = r.dados as {
        encontrada: boolean;
        marcas: { nome: string; dominios: string[]; fonte: string }[];
      };
      expect(d.encontrada).toBe(true);
      expect(d.marcas[0]?.nome).toBe("Itaú");
      expect(d.marcas[0]?.dominios).toContain("itau.com.br");
      expect(d.marcas[0]?.fonte).toMatch(/^https:/);
    }
  });

  it("AG-04: acha marca por domínio oficial e por subdomínio dele", async () => {
    for (const termo of ["bb.com.br", "www.bb.com.br"]) {
      const r = await buscarMarca.executar({ termo });
      expect(r.ok && (r.dados as { encontrada: boolean }).encontrada).toBe(true);
    }
  });

  it("AG-04: domínio parecido não vira oficial", async () => {
    for (const termo of ["fakebb.com.br", "meubb.com.br"]) {
      const r = await buscarMarca.executar({ termo });
      const nomes =
        r.ok && (r.dados as { marcas?: { nome: string }[] }).marcas
          ? (r.dados as { marcas: { nome: string }[] }).marcas.map((m) => m.nome)
          : [];
      expect(nomes).not.toContain("Banco do Brasil");
    }
  });

  it("AG-05: sem resultado devolve encontrada:false", async () => {
    const r = await buscarMarca.executar({ termo: "marca-que-nao-existe-xyz" });
    expect(r).toEqual({ ok: true, dados: { encontrada: false } });
  });
});
