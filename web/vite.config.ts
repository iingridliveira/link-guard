/// <reference types="vitest/config" />
import { fileURLToPath } from "node:url";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

export default defineConfig({
  // O .env fica na raiz do repositório; só variáveis VITE_ chegam ao navegador.
  envDir: fileURLToPath(new URL("..", import.meta.url)),
  plugins: [react()],
  server: { port: 5173 },
  test: {
    environment: "jsdom",
    include: ["tests/**/*.test.{ts,tsx}"],
    setupFiles: ["tests/setup.ts"],
    // Testes nunca usam a API real nem a simulada por env: cada teste injeta a sua.
    env: { VITE_API_SIMULADA: "" },
  },
});
