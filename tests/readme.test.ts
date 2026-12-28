import { existsSync, readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const raiz = fileURLToPath(new URL("..", import.meta.url));
const readme = readFileSync(`${raiz}README.md`, "utf8");

describe("README", () => {
  it("não tem campo por preencher", () => {
    expect(readme).not.toMatch(/\[PREENCHER/i);
  });

  it("todo link ou imagem relativa aponta para um arquivo que existe", () => {
    const alvos = [...readme.matchAll(/\]\(([^)#\s]+)[^)]*\)/g)].map((m) => m[1] ?? "");
    const locais = alvos.filter((alvo) => !/^[a-z]+:/i.test(alvo));
    expect(locais.length).toBeGreaterThan(0);
    expect(locais.filter((alvo) => !existsSync(raiz + alvo))).toEqual([]);
  });

  it("cita a quantidade de casos de eval que existe", () => {
    const casos = readdirSync(`${raiz}evals/casos`).filter((f) => f.endsWith(".json"));
    expect(readme).toContain(`${casos.length} casos`);
  });
});
