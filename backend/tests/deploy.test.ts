import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";

const raiz = new URL("../../", import.meta.url);
const render = readFileSync(new URL("render.yaml", raiz), "utf8");
const pkg = JSON.parse(readFileSync(new URL("backend/package.json", raiz), "utf8")) as {
  scripts: Record<string, string>;
};

describe("S6a: deploy do backend no Render", () => {
  it("S6a: health check aponta para a rota de saúde existente", () => {
    expect(render).toMatch(/healthCheckPath:\s*\/api\/saude\s/);
  });

  it("S6a: só a branch principal publica; previews desligados", () => {
    expect(render).toMatch(/branch:\s*main\s/);
    expect(render).toMatch(/previews:\s*\n\s+generation:\s*off/);
  });

  it("S6a: segredos e origem CORS não têm valor no repositório", () => {
    for (const chave of [
      "DATABASE_URL",
      "CORS_ORIGENS",
      "ANTHROPIC_API_KEY",
      "ANTHROPIC_BASE_URL",
    ]) {
      expect(render).toMatch(new RegExp(`key: ${chave}[^\\n]*\\n\\s+sync: false`));
    }
  });

  it("S6a: start de produção migra antes de subir; start normal não migra", () => {
    const [primeiro, segundo] = pkg.scripts["start:prod"]!.split("&&").map((s) => s.trim());
    expect(primeiro).toBe("node dist/db/migrar.js");
    expect(segundo).toBe("node dist/server.js");
    expect(pkg.scripts.start).toBe("node dist/server.js");
    expect(render).toMatch(/startCommand:\s*npm run start:prod -w backend/);
  });
});
