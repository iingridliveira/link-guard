import { describe, expect, it } from "vitest";
import { analyzeUrlForAgent, extractUrls } from "../src/analyzer";

/** Serializável = sobrevive a JSON sem perder nada (sem undefined, função, Date, Map...). */
function idaEVoltaJson(valor: unknown): unknown {
  return JSON.parse(JSON.stringify(valor));
}

describe("analyzeUrlForAgent (tool analisar_url)", () => {
  it("devolve um resultado serializável em JSON, sem campos undefined", () => {
    for (const url of [
      "https://www.itau.com.br/",
      "https://іtau.com.br/",
      "não é url",
      "http://10.0.0.1/x",
    ]) {
      const resultado = analyzeUrlForAgent(url);
      expect(idaEVoltaJson(resultado), url).toEqual(resultado);
      expect(Object.values(resultado).includes(undefined), url).toBe(false);
    }
  });

  it("AL-02: homógrafo traz a marca imitada e os domínios oficiais dela", () => {
    const resultado = analyzeUrlForAgent("https://іtau.com.br/");
    expect(resultado.classificacao).toBe("dangerous");
    expect(resultado.marca_imitada).toBe("Itaú");
    expect(resultado.dominios_oficiais_da_marca).toContain("itau.com.br");
    expect(resultado.host).toMatch(/^xn--/);
    expect(resultado.host_unicode).toBe("іtau.com.br");
    expect(resultado.dominio_oficial).toBe(false);
  });

  it("AL-03: domínio oficial vem marcado como oficial e safe", () => {
    const resultado = analyzeUrlForAgent("https://internetbanking.caixa.gov.br/");
    expect(resultado).toMatchObject({
      classificacao: "safe",
      dominio_oficial: true,
      dominio_registravel: "caixa.gov.br",
      marca_imitada: null,
      dominios_oficiais_da_marca: [],
      motivos: [],
    });
  });

  it("AL-04: marca + isca devolve motivos legíveis em português", () => {
    const resultado = analyzeUrlForAgent("https://itau-seguro-pix.com/");
    expect(resultado.classificacao).toBe("dangerous");
    expect(resultado.marca_imitada).toBe("Itaú");
    expect(resultado.motivos.some((m) => m.includes("palavra-isca"))).toBe(true);
    expect(resultado.pontuacao).toBeGreaterThanOrEqual(50);
  });

  it("corta a url devolvida em 2 KB, porque ela vai para o contexto do LLM", () => {
    const longa = `https://itau-seguro-pix.com/?q=${"a".repeat(10_000)}`;
    const resultado = analyzeUrlForAgent(longa);
    expect(resultado.url.length).toBeLessThanOrEqual(2048);
    expect(resultado.url.startsWith("https://itau-seguro-pix.com/?q=aaa")).toBe(true);
    expect(resultado.url_cortada).toBe(true);
    // A análise usa a URL inteira, não a cortada.
    expect(resultado.marca_imitada).toBe("Itaú");
  });

  it("url curta volta inteira e sem a marca de corte", () => {
    const resultado = analyzeUrlForAgent("https://www.itau.com.br/");
    expect(resultado.url).toBe("https://www.itau.com.br/");
    expect(resultado.url_cortada).toBe(false);
  });

  it("URL inválida não lança: devolve host nulo e um motivo", () => {
    const resultado = analyzeUrlForAgent("não é url");
    expect(resultado.host).toBeNull();
    expect(resultado.dominio_registravel).toBeNull();
    expect(resultado.classificacao).not.toBe("safe");
    expect(resultado.motivos.length).toBeGreaterThan(0);
  });
});

describe("extractUrls", () => {
  it("API-05: devolve as URLs http(s) na ordem, sem pontuação final colada", () => {
    expect(
      extractUrls("Veja https://a.com/x, depois http://b.com.br). E www.c.com e ftp://d.com"),
    ).toEqual(["https://a.com/x", "http://b.com.br"]);
  });

  it("texto sem link devolve lista vazia", () => {
    expect(extractUrls("oi, tudo bem?")).toEqual([]);
  });
});
