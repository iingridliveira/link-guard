import { describe, expect, it } from "vitest";
import { toolsDoAgente, toolsLocais } from "../../../src/agent/tools/index.js";

describe("lista de tools", () => {
  it("AG-04: nomes únicos; registrar_veredito fica fora da lista do loop", () => {
    const nomes = toolsDoAgente.map((t) => t.name);
    expect(new Set(nomes).size).toBe(nomes.length);
    expect(nomes).not.toContain("registrar_veredito");
    expect(toolsLocais.map((t) => t.name)).toContain("registrar_veredito");
  });
});
