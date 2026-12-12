#!/usr/bin/env node
// `npm run dev`: sobe o site (Vite, :5173) e o backend (tsx watch, :3333) juntos.
// Ctrl+C encerra os dois; se um cair, o outro também é encerrado.
// Só o site, com a API simulada: defina VITE_API_SIMULADA como 1 e rode `npm run dev -w @link-guard/web`.
import { spawn } from "node:child_process";

const processos = [
  ["site", ["run", "dev", "-w", "@link-guard/web"]],
  ["backend", ["run", "dev", "-w", "@link-guard/backend"]],
].map(([nome, args]) => {
  const filho = spawn("npm", args, { stdio: "inherit", shell: process.platform === "win32" });
  filho.on("exit", (codigo) => {
    console.log(`[dev] ${nome} saiu (código ${codigo ?? "sinal"}); encerrando o resto.`);
    encerrar(codigo ?? 1);
  });
  return filho;
});

let encerrando = false;
function encerrar(codigo) {
  if (encerrando) return;
  encerrando = true;
  for (const p of processos) if (p.exitCode === null) p.kill("SIGTERM");
  process.exitCode = codigo;
}

process.on("SIGINT", () => encerrar(0));
process.on("SIGTERM", () => encerrar(0));
