import { describe, expect, it } from "vitest";
import { analyzeLink } from "../src/analyzer";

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
