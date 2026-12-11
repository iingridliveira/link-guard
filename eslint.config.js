// ESLint flat config: typescript-eslint recomendado (sem regras com type-check) + Prettier.
import js from "@eslint/js";
import tseslint from "typescript-eslint";
import prettier from "eslint-config-prettier";
import globals from "globals";

export default tseslint.config(
  {
    ignores: [
      "dist/",
      "**/dist/",
      "node_modules/",
      ".orchestra/",
      "coverage/",
      "playwright-report/",
    ],
  },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    languageOptions: {
      ecmaVersion: 2022,
      sourceType: "module",
      globals: {
        ...globals.browser,
        ...globals.node,
        chrome: "readonly",
      },
    },
  },
  {
    // TODO(Ingrid): trocar `let href` por `const` em extension/src/content.ts e remover esta exceção.
    // O S0b não altera código da extensão (fora da lista de arquivos da tarefa).
    files: ["extension/src/content.ts"],
    rules: { "prefer-const": "off" },
  },
  prettier,
);
