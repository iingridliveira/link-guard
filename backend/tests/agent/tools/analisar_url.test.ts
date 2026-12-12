import { describe, expect, it } from "vitest";
import { analisarUrl } from "../../../src/agent/tools/analisar_url.js";

interface Dados {
  classificacao: string;
  marca_imitada: string | null;
  url: string;
  url_cortada: boolean;
}

describe("analisar_url", () => {
  it("AG-04: tem definição e rejeita argumento inválido", () => {
    expect(analisarUrl.name).toBe("analisar_url");
    expect(analisarUrl.description.length).toBeGreaterThan(10);
    expect(analisarUrl.parametros.safeParse({}).success).toBe(false);
    expect(analisarUrl.parametros.safeParse({ url: 42 }).success).toBe(false);
  });

  it("AG-05: URL inválida devolve ok:false sem lançar", async () => {
    const r = await analisarUrl.executar({ url: "isto não é url" });
    expect(r.ok).toBe(false);
  });

  it("AG-05: esquema que não é http(s) devolve ok:false", async () => {
    const r = await analisarUrl.executar({ url: "javascript:alert(1)" });
    expect(r.ok).toBe(false);
  });

  it("AG-07: marca como suspeito um domínio que imita banco", async () => {
    const r = await analisarUrl.executar({ url: "https://itau-seguranca.xyz/login" });
    expect(r.ok).toBe(true);
    if (r.ok) {
      const d = r.dados as Dados;
      expect(d.classificacao).not.toBe("safe");
      expect(d.marca_imitada).toBe("Itaú");
    }
  });

  it("AG-07: domínio oficial não vira falso positivo", async () => {
    const r = await analisarUrl.executar({ url: "https://www.itau.com.br/" });
    expect(r.ok).toBe(true);
    if (r.ok) expect((r.dados as Dados).classificacao).toBe("safe");
  });

  it("AG-10: corta a url do retorno em 2 KB", async () => {
    const longa = "https://itau-exemplo.xyz/" + "a".repeat(5000);
    const r = await analisarUrl.executar({ url: longa });
    expect(r.ok).toBe(true);
    if (r.ok) {
      const d = r.dados as Dados;
      expect(d.url.length).toBeLessThanOrEqual(2048);
      expect(d.url_cortada).toBe(true);
      expect(JSON.stringify(r.dados).length).toBeLessThan(8192);
    }
  });
});
