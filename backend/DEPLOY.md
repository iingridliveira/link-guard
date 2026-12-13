# Deploy do backend (Render + Neon)

Configuração declarativa em [`render.yaml`](../render.yaml) (raiz). Nada aqui cria recurso por você.

## Fluxo

1. **Neon**: crie o banco e copie a string de conexão (com `sslmode=require`).
2. **Render**: _New → Blueprint_ apontando para este repositório. Só a branch `main` publica; PRs e branches não mesclados não fazem deploy (`previews` desligado).
3. Preencha os valores marcados como `sync: false` no painel (nunca no repositório).

## Variáveis a configurar no Render

| Variável                               | Valor                                                                                                   |
| -------------------------------------- | ------------------------------------------------------------------------------------------------------- |
| `DATABASE_URL`                         | string de conexão do Neon                                                                               |
| `CORS_ORIGENS`                         | origem exata do site na Vercel (`https://…`, sem barra final); várias separadas por vírgula             |
| `LLM_PROVIDER` / `LLM_MODEL`           | `gemini` ou `anthropic` e o modelo (ver ADR-0002)                                                       |
| `GEMINI_API_KEY` / `ANTHROPIC_API_KEY` | só a chave do provedor escolhido                                                                        |
| `LLM_PRECO_ENTRADA_USD_1M` / `_SAIDA_` | opcional; só se o modelo não estiver na tabela de preços (AG-11). Não `LLM_PROVIDER=falso` em produção. |

`NODE_VERSION` (22.18.0), `NODE_ENV` e `TRUST_PROXY` já vêm no `render.yaml`.

## Start e migração

- `npm run start:prod -w backend` = `node dist/db/migrar.js && node dist/server.js`: aplica as migrações do Drizzle e só então sobe. Se a migração falhar, o processo sai com erro e o servidor não inicia (o deploy falha no health check/Render mantém a versão anterior).
- `npm start -w backend` e `npm run dev` continuam sem migrar (desenvolvimento e testes).

## Health check

`GET /api/saude` → `200 { "ok": true }`, sem `X-Cliente-Id` (API-04). Configurado em `healthCheckPath`.
