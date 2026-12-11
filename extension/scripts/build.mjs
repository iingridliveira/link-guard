import { build } from "esbuild";
import { cpSync, mkdirSync, rmSync } from "node:fs";

const outDir = "dist";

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
});

cpSync("manifest.json", `${outDir}/manifest.json`);
cpSync("src/popup/popup.html", `${outDir}/popup/popup.html`);

console.log("Build concluído em ./dist");
