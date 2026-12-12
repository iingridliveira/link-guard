import { defineConfig, devices } from "@playwright/test";

// Portas próprias para não brigar com o `npm run dev` (5173 e 3333).
const PORTA_API = 3399;
const PORTA_SITE = 5199;

export default defineConfig({
  testDir: "e2e",
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [["list"], ["html", { open: "never" }]] : "list",
  use: {
    baseURL: `http://localhost:${PORTA_SITE}`,
    trace: "retain-on-failure",
  },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
  webServer: [
    {
      // Backend com LLM falso e banco em memória (e2e/servidor.ts).
      command: "npx tsx e2e/servidor.ts",
      port: PORTA_API,
      reuseExistingServer: false,
      env: {
        PORT: String(PORTA_API),
        HOST: "127.0.0.1",
        CORS_ORIGENS: `http://localhost:${PORTA_SITE}`,
        // HI-02 cria mais de 50 análises; o limite por IP não é o que está em teste aqui.
        LIMITE_POR_IP_MIN: "1000",
        TETO_DIARIO: "100000",
        RETENCAO_AGENDADA: "false",
      },
    },
    {
      command: `npm run dev -w @link-guard/web -- --port ${PORTA_SITE} --strictPort`,
      url: `http://localhost:${PORTA_SITE}`,
      reuseExistingServer: false,
      env: { VITE_API_URL: `http://localhost:${PORTA_API}`, VITE_API_SIMULADA: "" },
    },
  ],
});
