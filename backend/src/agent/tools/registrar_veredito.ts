import { VereditoSchema } from "../loop.js";
import type { Tool } from "../tipos.js";

/** Tool final (AG-06): o loop encerra nela e valida o veredito com o schema `Veredito`. */
export const registrarVeredito: Tool<typeof VereditoSchema> = {
  name: "registrar_veredito",
  description:
    "Tool final: registra o veredito estruturado e encerra a análise. Chame exatamente uma vez, quando tiver concluído. Devolve o próprio veredito registrado.",
  parametros: VereditoSchema,
  executar: (veredito) => Promise.resolve({ ok: true, dados: veredito }),
};
