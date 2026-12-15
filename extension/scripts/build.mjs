import { build } from "esbuild";
import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { gerarManifest, origemDaApi, URL_API_DEV, URL_API_PRODUCAO } from "./manifest.mjs";

const outDir = "dist";

// --producao usa o backend no Render; LINK_GUARD_API_URL sobrepõe as duas opções.
const producao = process.argv.includes("--producao");
const apiUrl = origemDaApi(
  process.env.LINK_GUARD_API_URL || (producao ? URL_API_PRODUCAO : URL_API_DEV),
);

rmSync(outDir, { recursive: true, force: true });
mkdirSync(`${outDir}/popup`, { recursive: true });

await build({
  entryPoints: {
    background: "src/background.ts",
    content: "src/content.ts",
    "popup/popup": "src/popup/popup.ts",
  },
  bundle: true,
  outdir: outDir,
  format: "iife",
  target: "es2020",
  define: { __LINK_GUARD_API_URL__: JSON.stringify(apiUrl) },
});

const base = JSON.parse(readFileSync("manifest.json", "utf8"));
writeFileSync(
  `${outDir}/manifest.json`,
  JSON.stringify(gerarManifest(base, apiUrl), null, 2) + "\n",
);
cpSync("src/popup/popup.html", `${outDir}/popup/popup.html`);
cpSync("src/content.css", `${outDir}/content.css`);
cpSync("src/popup/fontes", `${outDir}/popup/fontes`, { recursive: true });
cpSync("icons", `${outDir}/icons`, { recursive: true });

console.log(`Build concluído em ./dist (API: ${apiUrl})`);
