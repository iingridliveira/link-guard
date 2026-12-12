import { readFileSync } from "node:fs";
import { z } from "zod";
import type { Tool } from "../tipos.js";

const CatalogoSchema = z.object({
  marcas: z.array(
    z.object({
      id: z.string(),
      nome: z.string(),
      categoria: z.string().optional(),
      dominios: z.array(z.string()),
      termos: z.array(z.string()),
      termos_com_isca: z.array(z.string()).optional(),
      fonte: z.string(),
    }),
  ),
});
type Marca = z.infer<typeof CatalogoSchema>["marcas"][number];

let catalogo: Marca[] | undefined;

/** Lê `data/brands.json` (raiz do repo) uma vez. */
function carregarCatalogo(): Marca[] {
  if (!catalogo) {
    const caminho = new URL("../../../../data/brands.json", import.meta.url);
    catalogo = CatalogoSchema.parse(JSON.parse(readFileSync(caminho, "utf8"))).marcas;
  }
  return catalogo;
}

function normalizar(texto: string): string {
  return texto
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9.]/g, "");
}

const MAX_RESULTADOS = 5;

const Parametros = z.object({
  termo: z
    .string()
    .min(1)
    .max(100)
    .describe("Nome da marca, termo ou domínio a procurar (ex.: Itaú, bb.com.br)."),
});

export const buscarMarca: Tool<typeof Parametros> = {
  name: "buscar_marca",
  description:
    "Procura uma marca no catálogo de marcas e domínios oficiais. Use para conferir se um domínio pertence à marca que a mensagem cita. Devolve nome, domínios oficiais e fonte, ou encontrada:false.",
  parametros: Parametros,
  executar: ({ termo }) => {
    try {
      const alvo = normalizar(termo);
      if (alvo.length === 0) return Promise.resolve({ ok: true, dados: { encontrada: false } });
      const achadas = carregarCatalogo().filter((m) => {
        // Domínio: igualdade ou sufixo de rótulo (www.bb.com.br). Nunca substring (fakebb.com.br).
        const dominios = m.dominios.map(normalizar);
        if (dominios.some((d) => alvo === d || alvo.endsWith("." + d))) return true;
        // Nome e termos: substring, para tolerar variações do que o modelo digita.
        const chaves = [m.id, m.nome, ...m.termos, ...(m.termos_com_isca ?? [])].map(normalizar);
        return chaves.some(
          (c) => c === alvo || (alvo.length >= 3 && (c.includes(alvo) || alvo.includes(c))),
        );
      });
      if (achadas.length === 0) return Promise.resolve({ ok: true, dados: { encontrada: false } });
      return Promise.resolve({
        ok: true,
        dados: {
          encontrada: true,
          marcas: achadas
            .slice(0, MAX_RESULTADOS)
            .map((m) => ({ nome: m.nome, dominios: m.dominios, fonte: m.fonte })),
        },
      });
    } catch {
      return Promise.resolve({ ok: false, erro: "catálogo de marcas indisponível" });
    }
  },
};
