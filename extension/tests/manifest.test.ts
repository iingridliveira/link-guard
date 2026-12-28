import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { gerarManifest, origemDaApi, URL_API_PRODUCAO } from "../scripts/manifest.mjs";

const base = JSON.parse(readFileSync(resolve(__dirname, "../manifest.json"), "utf8")) as Record<
  string,
  unknown
>;

describe("permissão de host mínima", () => {
  it("I6: host_permissions tem só a origem da API, nada de <all_urls> nem curinga", () => {
    const manifest = gerarManifest(base, "https://link-guard-backend.onrender.com");
    expect(manifest.host_permissions).toEqual(["https://link-guard-backend.onrender.com/*"]);
    // "scripting" ficou de fora: os scripts são declarados no manifest e nada chama chrome.scripting.
    expect(manifest.permissions).toEqual(["activeTab", "storage"]);
  });

  it("I6: a URL de produção é a do backend no Render, em https", () => {
    expect(URL_API_PRODUCAO).toBe("https://link-guard-backend.onrender.com");
  });

  it("I6: aceita só a origem (sem caminho nem barra final)", () => {
    expect(origemDaApi("https://api.exemplo.com/")).toBe("https://api.exemplo.com");
    expect(origemDaApi("http://localhost:3333")).toBe("http://localhost:3333");
    expect(origemDaApi("http://127.0.0.1:3333")).toBe("http://127.0.0.1:3333");
  });

  it("I6: recusa http fora de localhost, URL com caminho e coisa que não é URL", () => {
    expect(() => origemDaApi("http://api.exemplo.com")).toThrow(/https/);
    expect(() => origemDaApi("https://api.exemplo.com/v1")).toThrow(/caminho/);
    expect(() => origemDaApi("https://*.exemplo.com")).toThrow();
    expect(() => origemDaApi("nao-e-url")).toThrow();
  });

  it("I6: o manifest versionado não pede host além do content script", () => {
    expect(base.host_permissions).toBeUndefined();
  });
});
