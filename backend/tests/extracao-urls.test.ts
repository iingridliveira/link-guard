import { extractUrls } from "@link-guard/analyzer";
import { describe, expect, it } from "vitest";
import * as rotas from "../src/rotas/analises.js";

// Issue #26: o backend usa a mesma extração de links do analyzer (API-05), sem cópia local.
describe("extração de links da rota de análises", () => {
  it("não mantém uma cópia local de extrairUrls", () => {
    expect("extrairUrls" in rotas).toBe(false);
  });

  it("o analyzer escolhe o primeiro link e tira a pontuação final", () => {
    const texto = "Pague aqui: https://golpe.example/taxa. Ou https://outro.example/x)";
    expect(extractUrls(texto)).toEqual(["https://golpe.example/taxa", "https://outro.example/x"]);
  });
});
