---
name: verify-change
description: Roda a escada de verificação do projeto do mais barato para o mais caro, lê só a saída de falha e decide o que corrigir. Use depois de qualquer mudança de código, antes de dizer que terminou e sempre que um hook, o Husky ou o CI falhar.
---

<!-- Adaptado de "verify-change" (skills-pda, Iasmim Oliveira, MIT). Ver CREDITOS.md. -->

# Verificar uma mudança

Pare no primeiro degrau que falhar. Corrija esse degrau e rode de novo. Não pule degraus.

| Degrau | Comando | Prova que | Custo |
|---|---|---|---|
| 1 | `npm run typecheck` | tipos e contratos | segundos |
| 2 | `npm run lint` | regras de código e de fronteira | segundos |
| 3 | `npm test` | comportamento (unitários e integração, rede mockada) | dezenas de segundos |
| 4 | `npm run evals` | o agente decide certo nos casos de `evals/casos/` (usa LLM real: rode só se mexeu em `backend/src/agent/**`) | ~1 min, gasta tokens |
| 5 | `npm run e2e` | fluxos centrais no navegador (Playwright) | minutos |

`npm run verify` roda os degraus 1 a 3. Rode o 4 se mexeu no agente e o 5 se mexeu em `frontend/` ou em rotas da API.

## Lendo falhas

- **Erro de tipo em schema de tool:** o schema zod mudou. Atualize a tool, o teste da tool e o caso de eval que a usa.
- **Teste falhou:** decida primeiro se o código ou o teste está errado. Se o comportamento mudou de propósito, a spec precisa dizer
  isso (atualize o critério em `specs/`); se não, corrija o código.
- **Eval falhou:** leia `evals/resultados/<último>.json`, veja as tool calls do caso e o motivo. Ajuste o prompt em
  `backend/src/agent/prompts/` ou a tool. Nunca afrouxe o critério do caso para passar.
- **commitlint recusou:** a mensagem precisa seguir `tipo(escopo): descrição` (Conventional Commits).

## Nunca

- `--no-verify`, `it.skip`, `describe.only`, apagar teste que falha ou afrouxar asserção para ficar verde.
- Editar `.github/workflows/`, configuração de lint ou `evals/casos/` para fazer uma verificação passar.
- Dizer "pronto" com degrau vermelho. Devolva `STATUS: BLOCKED` com o resumo da falha (até 30 linhas).
