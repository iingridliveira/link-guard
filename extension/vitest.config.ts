import { defineConfig } from "vitest/config";

export default defineConfig({
  // O build define a origem da API; nos testes, uma origem fixa.
  define: { __LINK_GUARD_API_URL__: JSON.stringify("https://api.teste") },
  test: {
    environment: "jsdom",
    include: ["tests/**/*.test.ts"],
  },
});
