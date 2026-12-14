# Deploy do backend (Render + Neon)

## Criar o serviço depois do merge na `main`

Use **New → Blueprint** com [`render.yaml`](../render.yaml) ou configure um **Web Service** manualmente. Escolha só um caminho para não duplicar o serviço. O Blueprint usa o plano Free para a demo e não cria banco. No Neon, use **Connect** no banco existente e copie a string de conexão TLS.

| Campo do Web Service         | Valor                                              |
| ---------------------------- | -------------------------------------------------- |
| Name                         | `link-guard-backend`                               |
| Language                     | Node                                               |
| Branch                       | `main`                                             |
| Instance type                | Free para a demo (pode dormir quando ocioso)       |
| Root Directory               | Vazio (raiz do monorepo)                           |
| Build Command                | `npm ci --include=dev && npm run build -w backend` |
| Start Command                | `npm run start:prod -w backend`                    |
| Health Check Path (Advanced) | `/api/saude`                                       |

### Environment Variables

| Variável             | Valor                                                                                                              |
| -------------------- | ------------------------------------------------------------------------------------------------------------------ |
| `DATABASE_URL`       | String de conexão TLS copiada do Neon, apenas no painel                                                            |
| `CORS_ORIGENS`       | Origem exata do site na Vercel (`https://…`, sem barra final); várias separadas por vírgula                        |
| `LLM_PROVIDER`       | `anthropic`                                                                                                        |
| `LLM_MODEL`          | Opcional; o padrão é `claude-haiku-5-5`                                                                            |
| `ANTHROPIC_API_KEY`  | Chave Cosmos Pro, apenas no painel                                                                                 |
| `ANTHROPIC_BASE_URL` | URL base HTTPS da Cosmos Pro (sem `/v1/messages`), apenas no painel. Sem ela, o SDK usa a API oficial da Anthropic |
| `NODE_VERSION`       | `22.18.0`                                                                                                          |
| `NODE_ENV`           | `production`                                                                                                       |
| `TRUST_PROXY`        | `1` com um salto de proxy do Render antes do serviço; confirme a topologia se adicionar outro proxy                |

Para o Blueprint, os valores marcados `sync: false` são fornecidos no painel. Não adicione credenciais da demo ao GitHub, à Vercel ou à extensão. Deixe `PORT` a cargo do Render. Se souber a tarifa da Cosmos Pro, configure `LLM_PRECO_ENTRADA_USD_1M` e `LLM_PRECO_SAIDA_USD_1M` juntas.

## Verificar depois de publicar

1. Confira nos logs do Render que aparece `Migrações aplicadas.` antes da inicialização do servidor. `start:prod` aplica as migrações do Drizzle e só sobe o backend se elas passarem; não é necessário criar tabelas no painel do Neon. `start` e `dev` continuam sem migrar.
2. Abra `https://<servico>.onrender.com/api/saude`. Espere HTTP `200` com `{"ok":true}`, sem `X-Cliente-Id` (API-04).
3. Configure `VITE_API_URL` na Vercel com a URL pública do backend, sem `/api/saude`, e publique o site novamente. Confirme que a origem publicada coincide com `CORS_ORIGENS`.
4. Envie uma mensagem de teste sem dados pessoais pelo site e confirme que a análise aparece no Histórico. O healthcheck sozinho não verifica Cosmos, CORS nem persistência.
