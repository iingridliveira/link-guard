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
    "https://www.itaucard.com.br/",
    // Ponto final no host (forma absoluta do DNS) continua sendo o domínio oficial.
    "https://itau.com.br./",
    "https://www.gov.br./receitafederal",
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

describe("AL-02: homógrafo de marca do catálogo é dangerous e nomeia a marca", () => {
  it.each([
    // і, а, о, р e у abaixo são letras cirílicas ou gregas que parecem latinas.
    ["https://іtau.com.br/", "Itaú"], // і cirílico
    ["https://nubаnk.com.br/login", "Nubank"], // а cirílico
    ["https://gοogle.com/", "Google"], // ο grego
    ["https://раypal.com/", "PayPal"], // р e а cirílicos
    ["https://соrreios.com.br/rastreio", "Correios"], // с e о cirílicos
    ["https://bradescо.com/", "Bradesco"], // о cirílico, em outro sufixo
  ])("AL-02: %s imita %s", (url, marca) => {
    const result = analyzeLink(url);
    expect(result.verdict).toBe("dangerous");
    expect(result.brand).toBe(marca);
    expect(result.reasons.some((r) => r.includes(marca) && r.includes("homógrafo"))).toBe(true);
  });

  it("AL-02: acento que imita a marca (itaú.com) também é homógrafo", () => {
    const result = analyzeLink("https://itaú.com/");
    expect(result.verdict).toBe("dangerous");
    expect(result.brand).toBe("Itaú");
  });
});

describe("IDN legítimo", () => {
  it.each([
    "https://açaí.com.br/",
    "https://www.pãodequeijo.com.br/cardapio",
    "https://coração.com.br/",
  ])("%s não vira dangerous nem suspicious só por ter acento", (url) => {
    const result = analyzeLink(url);
    expect(result.verdict).toBe("safe");
    expect(result.brand).toBeUndefined();
  });

  it("domínio todo em outro alfabeto continua sinalizado como punycode", () => {
    const result = analyzeLink("https://пример.рф/");
    expect(result.reasons.some((r) => r.includes("punycode"))).toBe(true);
  });
});

describe("AL-04: marca + palavra-isca em domínio que não é da marca", () => {
  it.each([
    ["https://itau-seguro-pix.com/", "Itaú"],
    ["https://atualizacao-nubank.xyz/", "Nubank"],
    ["https://gov-br-regularizar.online/cpf", "gov.br"],
    ["https://correios-taxa-entrega.com/", "Correios"],
    ["https://mercadolivre-desbloqueio.net/", "Mercado Livre"],
  ])("AL-04: %s é dangerous (marca %s)", (url, marca) => {
    const result = analyzeLink(url);
    expect(result.verdict).toBe("dangerous");
    expect(result.brand).toBe(marca);
    expect(result.reasons.some((r) => r.includes("palavra-isca"))).toBe(true);
  });

  it.each([
    ["https://caixa-regularizar.com.br/", "Caixa Econômica Federal"],
    ["https://receita-restituicao.com/", "Receita Federal"],
    ["https://itau.atualizacao-cadastral.site/", "Itaú"],
  ])("AL-04: %s é ao menos suspicious (marca %s)", (url, marca) => {
    const result = analyzeLink(url);
    expect(["suspicious", "dangerous"]).toContain(result.verdict);
    expect(result.brand).toBe(marca);
  });

  it.each([
    "https://www.seguropix.com.br/", // isca sem marca
    "https://www.caixadagua.com.br/", // palavra comum sem isca
    "https://www.receitasdavovo.com.br/", // "receita" comum sem isca
    "https://www.nubank.com.br/seguro-de-vida", // domínio oficial
  ])("AL-04: %s não é acusado de marca + isca", (url) => {
    const result = analyzeLink(url);
    expect(result.reasons.some((r) => r.includes("palavra-isca"))).toBe(false);
    expect(result.verdict).toBe("safe");
  });
});
