import { describe, expect, it } from "vitest";
import { analyzeLink } from "../src/analyzer";
import catalogo from "../../../data/brands.json" with { type: "json" };

describe("domínio registrável com sufixo brasileiro", () => {
  it("compara a marca com o nome antes de .com.br, não com 'com.br'", () => {
    // Antes do tldts, www.goggle.com.br virava "com.br" e o typosquatting de google passava batido.
    const result = analyzeLink("https://www.goggle.com.br/");
    expect(result.reasons.some((r) => r.includes("typosquatting"))).toBe(true);
  });

  it("não acusa typosquatting em domínio .com.br sem relação com marca", () => {
    const result = analyzeLink("https://www.padariadobairro.com.br/");
    expect(result.verdict).toBe("safe");
    expect(result.reasons).toHaveLength(0);
  });
});

describe("catálogo de marcas (data/brands.json)", () => {
  it("toda marca tem nome, ao menos um domínio, termos e fonte https", () => {
    for (const marca of catalogo.marcas) {
      expect(marca.nome, marca.id).not.toBe("");
      expect(marca.dominios.length, marca.id).toBeGreaterThan(0);
      expect(marca.termos.length, marca.id).toBeGreaterThan(0);
      expect(marca.fonte, marca.id).toMatch(/^https:\/\//);
      for (const termo of [...marca.termos, ...marca.termos_com_isca]) {
        expect(termo, marca.id).toMatch(/^[a-z0-9]+$/);
      }
    }
  });

  it("ids não se repetem", () => {
    const ids = catalogo.marcas.map((m) => m.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it("cobre bancos, carteiras, gov.br, Receita, Correios e varejistas do Brasil", () => {
    const ids = new Set(catalogo.marcas.map((m) => m.id));
    for (const id of ["itau", "banco-do-brasil", "caixa", "nubank", "picpay", "mercadopago"]) {
      expect(ids.has(id), id).toBe(true);
    }
    for (const id of ["govbr", "receita-federal", "correios", "mercadolivre", "magalu", "shopee"]) {
      expect(ids.has(id), id).toBe(true);
    }
  });
});

describe("AL-03: domínio oficial do catálogo é safe", () => {
  it.each([
    "https://www.itau.com.br/",
    "https://internetbanking.caixa.gov.br/",
    "https://www.bb.com.br/pbb/pagina-inicial",
    "https://www.gov.br/receitafederal/pt-br",
    "https://rastreamento.correios.com.br/app/index.php",
    "https://www.mercadolivre.com.br/ofertas",
    "https://acesso.gov.br/login",
    "https://pagseguro.uol.com.br/",
    "https://www.nubank.com.br/seguro-de-vida",
    // Hoje viram falso positivo: palavra de credencial em subdomínio oficial e marca em sufixo .com.br.
    "https://secure.itau.com.br/",
    "https://login.caixa.gov.br/",
    "https://www.amazon.com.br/",
    "https://www.google.com.br/",
  ])("AL-03: %s é safe e sem razões de marca", (url) => {
    const result = analyzeLink(url);
    expect(result.verdict).toBe("safe");
    expect(result.reasons).toHaveLength(0);
  });
});

describe("sem falso positivo em domínios brasileiros legítimos", () => {
  it.each([
    "https://www.shop.com/",
    "https://www.itaipu.gov.br/",
    "https://www.serasaexperian.com.br/",
  ])("%s não é acusado de imitar marca", (url) => {
    const result = analyzeLink(url);
    expect(
      result.reasons.some((r) => r.includes("typosquatting") || r.includes("personificação")),
    ).toBe(false);
  });

  it("sufixo de três partes (.am.gov.br) não conta como excesso de subdomínios", () => {
    const result = analyzeLink("https://www.amazonas.am.gov.br/");
    expect(result.reasons.some((r) => r.includes("subdomínios"))).toBe(false);
  });
});
