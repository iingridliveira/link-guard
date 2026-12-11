import { buildApp } from "./app.js";
import { carregarConfig } from "./config.js";

const config = carregarConfig();
const app = await buildApp({ config });

try {
  await app.listen({ port: config.porta, host: config.host });
} catch (err) {
  app.log.error({ err }, "falha ao subir o servidor");
  process.exit(1);
}
