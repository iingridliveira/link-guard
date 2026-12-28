import { describe, expect, it } from "vitest";
import { analyzeLink, analyzeLinks } from "../src/analyzer";

describe("analyzeLink", () => {
  it("marks a normal HTTPS link as safe", () => {
    const result = analyzeLink("https://www.wikipedia.org/wiki/Cat");
    expect(result.verdict).toBe("safe");
    expect(result.reasons).toHaveLength(0);
  });

  it("flags malformed URLs", () => {
    const result = analyzeLink("not a url");
    expect(result.verdict).not.toBe("safe");
    expect(result.reasons.some((r) => r.includes("inválida"))).toBe(true);
  });

  it("flags raw IP addresses as suspicious", () => {
    const result = analyzeLink("http://192.168.1.50/login");
    expect(result.score).toBeGreaterThanOrEqual(30);
    expect(result.reasons.some((r) => r.includes("IP"))).toBe(true);
  });

  it("flags punycode / homograph domains", () => {
    const result = analyzeLink("https://xn--pple-43d.com/account");
    expect(result.reasons.some((r) => r.includes("punycode"))).toBe(true);
  });

  it("flags domains mixing Latin and Cyrillic characters", () => {
    const result = analyzeLink("https://аpple.com/verify");
    expect(result.reasons.some((r) => r.includes("homoglifos"))).toBe(true);
  });

  it("flags known URL shorteners", () => {
    const result = analyzeLink("https://bit.ly/3xample");
    expect(result.reasons.some((r) => r.includes("encurtado"))).toBe(true);
  });

  it("flags the '@' authority trick", () => {
    const result = analyzeLink("https://www.paypal.com@evil-site.ru/login");
    expect(result.verdict).toBe("dangerous");
    expect(result.reasons.some((r) => r.includes("@"))).toBe(true);
  });

  it("flags excessive subdomains", () => {
    const result = analyzeLink(
      "https://login.secure.account.paypal.verification.example-attacker.com/",
    );
    expect(result.reasons.some((r) => r.includes("subdomínios"))).toBe(true);
  });

  it("flags typosquatting close to a known brand", () => {
    const result = analyzeLink("https://paypa1.com/login");
    expect(result.reasons.some((r) => r.includes("typosquatting"))).toBe(true);
  });

  it("flags brand names embedded in an unrelated domain", () => {
    const result = analyzeLink("https://paypal-security-update.com/confirm");
    expect(
      result.reasons.some((r) => r.includes("personificação") || r.includes("typosquatting")),
    ).toBe(true);
  });

  it("does not flag the real brand domain", () => {
    const result = analyzeLink("https://www.paypal.com/signin");
    expect(result.reasons.some((r) => r.includes("typosquatting"))).toBe(false);
    expect(result.reasons.some((r) => r.includes("personificação"))).toBe(false);
  });

  it("flags a mismatch between visible link text and the real destination", () => {
    const result = analyzeLink("https://evil-tracker.net/x", "www.google.com");
    expect(result.reasons.some((r) => r.includes("mismatch"))).toBe(true);
  });

  it.each([
    [
      "https://www.linkedin.com/in/exemplo/",
      "Desenvolvedor Full-Stack | React • Node.js • TypeScript",
    ],
    ["https://github.com/exemplo/projeto", "Abrir README.md"],
    ["https://github.com/exemplo/projeto", "Vue.js"],
    ["https://github.com/exemplo/projeto", "Documentação do example.org"],
  ])("FP-01: não trata texto comum de link como endereço: %s (%s)", (url, text) => {
    expect(analyzeLink(url, text).verdict).toBe("safe");
  });

  it.each([
    "example.org",
    " www.example.org ",
    "https://example.org/path",
    "www.example.org/path",
    "example.org/path",
    "example.org:8443",
  ])("FP-01: continua sinalizando endereço explícito diferente do destino: %s", (text) => {
    expect(analyzeLink("https://example.net/", text).reasons.join(" ")).toContain("mismatch");
  });

  it.each([
    "Acesse paypal.com para confirmar",
    "Clique: www.itau.com.br",
    "Banco do Brasil - bb.com.br",
    "paypal.com →",
    "(paypal.com)",
    "paypal.com!",
    "paypal.com.",
    "*paypal.com*",
    "paypal.com|",
    "paypal.com—entre",
    "«paypal.com»",
    "paypal.com:",
    "Acesse paypal.com…",
    "paypal.com\u200b",
    "🔒 paypal.com",
    "https://paypal.com, entre agora",
    "Confira www.example.net e www.example.org",
    "Acesse https://example.org/docs",
  ])("FP-01: compara endereços exibidos com contexto ou pontuação: %s", (text) => {
    expect(analyzeLink("https://www.example.net/", text).reasons.join(" ")).toContain("mismatch");
  });

  it.each(["README.md", "main.py", "script.sh"])(
    "FP-01: não confunde o arquivo %s com endereço",
    (text) => {
      expect(analyzeLink("https://github.com/exemplo/projeto", text).verdict).toBe("safe");
    },
  );

  it("FP-01: preserva a regra para um endereço explícito que lembra um arquivo", () => {
    expect(analyzeLink("https://example.net/", "https://readme.md/").reasons.join(" ")).toContain(
      "mismatch",
    );
  });

  it.each([
    "pay\u200bpal.com",
    "paypal\u2060.com",
    "pay\u00adpal.com",
    "paypal.com\u200bentre",
    "Acesse pay\u200bpal.com agora",
  ])("FP-01: caractere invisível no texto não esconde o domínio (caso %#)", (text) => {
    expect(analyzeLink("https://www.example.net/", text).reasons.join(" ")).toContain("paypal.com");
  });

  it.each(["Acesse seu-banco.com.br agora", "bit.sh", "x.py"])(
    "FP-02: limite aceito na spec, sem divergência por texto: %s",
    (text) => {
      expect(analyzeLink("https://www.example.net/", text).reasons).toEqual([]);
    },
  );

  it.each([
    "www.paypal.com\\login",
    "https://paypal.com\\login",
    "paypal.com\\",
    "paypal\u3002com",
    "paypal\uff0ecom",
  ])(
    "FP-01: barra invertida e ponto de largura total contam como no navegador (caso %#)",
    (text) => {
      expect(analyzeLink("https://www.example.net/", text).reasons.join(" ")).toContain(
        "paypal.com",
      );
    },
  );

  it.each(["C:\\projetos\\app.py", "src\\README.md"])(
    "FP-01: caminho de arquivo do Windows não é endereço: %s",
    (text) => {
      expect(analyzeLink("https://www.example.net/", text).reasons).toEqual([]);
    },
  );

  it.each([
    "Acesse:paypal.com",
    "Pix:nubank.com.br",
    "Entre:www.paypal.com",
    "Link:https://paypal.com",
  ])("FP-01: dois-pontos colado ao endereço não esconde o domínio: %s", (text) => {
    expect(analyzeLink("https://evil.xyz/", text).reasons.join(" ")).toMatch(
      /paypal\.com|nubank\.com\.br/,
    );
  });

  // Todo sinal ASCII, e não uma lista escolhida: foi assim que as rodadas anteriores deixaram fugas.
  const SINAIS = [
    ...Array.from({ length: 94 }, (_, i) => String.fromCharCode(33 + i)).filter(
      (c) => !/[a-z0-9]/i.test(c),
    ),
    ...["..", "...", "//", "://", "::", "->", "…", "：", "／"],
  ];
  it.each(["paypal.com", "www.paypal.com", "https://paypal.com"])(
    "FP-01: nenhum sinal colado antes ou depois esconde %s",
    (endereco) => {
      const escapam = SINAIS.flatMap((s) => [`Acesse${s}${endereco}`, `${endereco}${s}entre`])
        .filter((texto) => !/^Acesse[-.]\w|^Acesse@[pw]/.test(texto)) // outro domínio ou e-mail
        .filter((texto) => analyzeLink("https://evil.xyz/", texto).score < 35);
      expect(escapam).toEqual([]);
    },
  );

  it.each([
    ["https://pt.wikipedia.org/wiki/x", "https://pt.wikipedia.org/wiki/Discussão:paypal.com"],
    ["https://example.org/", "https://example.org/entrar?voltar=https://paypal.com/a&x=1"],
    ["https://example.org/", "Site:example.org"],
    ["https://example.org/", "example.org:443/ajuda"],
    ["https://github.com/a/b", "docs/README.md"],
    ["https://example.org/", "suporte@paypal.com"],
  ])(
    "FP-01: parte de um endereço, arquivo ou e-mail não vira outro endereço: %s (%s)",
    (url, text) => {
      expect(analyzeLink(url, text).reasons).toEqual([]);
    },
  );

  it("FP-01: texto hostil com milhares de pontos não trava a página", () => {
    const inicio = performance.now();
    analyzeLink("https://evil.xyz/", "a.".repeat(20_000));
    expect(performance.now() - inicio).toBeLessThan(1000);
  });

  it("does not flag matching link text and destination", () => {
    const result = analyzeLink("https://www.github.com/", "www.github.com");
    expect(result.reasons.some((r) => r.includes("mismatch"))).toBe(false);
  });

  it("classifies overall severity via score thresholds", () => {
    const safe = analyzeLink("https://www.mozilla.org/");
    const dangerous = analyzeLink("http://192.168.0.1@paypa1.com.suspicious-login.top/verify");
    expect(safe.verdict).toBe("safe");
    expect(dangerous.verdict).toBe("dangerous");
    expect(dangerous.score).toBeGreaterThan(safe.score);
  });
});

describe("analyzeLinks", () => {
  it("analyzes a batch of links and preserves order", () => {
    const results = analyzeLinks([
      { url: "https://www.wikipedia.org" },
      { url: "https://bit.ly/abc" },
    ]);
    expect(results).toHaveLength(2);
    expect(results[0].verdict).toBe("safe");
    expect(results[1].reasons.length).toBeGreaterThan(0);
  });
});
