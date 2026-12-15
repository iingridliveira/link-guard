import { describe, expect, it } from "vitest";
import { tempoDosEvals } from "../../evals/runner.js";

// #31: o tempo maior vale só para os evals; sem a variável, usa o mesmo da produção (API-06).
describe("tempo dos evals", () => {
  it("sem EVALS_TIMEOUT_MS usa o tempo da produção", () => {
    expect(tempoDosEvals(undefined, 20_000)).toBe(20_000);
    expect(tempoDosEvals("  ", 20_000)).toBe(20_000);
  });

  it("aceita um inteiro entre 1 s e 120 s", () => {
    expect(tempoDosEvals("45000", 20_000)).toBe(45_000);
  });

  it("recusa valor fora do intervalo ou não inteiro", () => {
    for (const v of ["999", "120001", "abc", "4.5e4.1", "-1"]) {
      expect(() => tempoDosEvals(v, 20_000)).toThrow(/EVALS_TIMEOUT_MS inválido/);
    }
  });
});
