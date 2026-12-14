# Deploy do site (Vercel)

O site é estático (React + Vite, navegação por `#`), então não precisa de regra de reescrita.
O [`vercel.json`](../vercel.json) da raiz instala o monorepo inteiro (o site usa `@link-guard/analyzer`) e publica `web/dist`.

## Criar o projeto depois do merge na `main`

1. Na Vercel: **Add New → Project** e importe o repositório `link-guard`.
2. **Root Directory**: deixe a raiz do repositório (não escolha `web/`). Os comandos vêm do `vercel.json`.
3. **Environment Variables** (Production):

| Variável       | Valor                                                       |
| -------------- | ----------------------------------------------------------- |
| `VITE_API_URL` | `https://link-guard-backend.onrender.com` (sem barra final) |

Não configure `VITE_API_SIMULADA` nem `VITE_MURAL_HABILITADO`. Só variáveis `VITE_*` chegam ao navegador; nenhuma chave entra aqui (ADR-0001).

4. **Deploy**. Anote a URL de produção (`https://<projeto>.vercel.app`).

## Depois de publicar

1. No Render, ponha a URL do site em `CORS_ORIGENS` (origem exata, sem barra final) e salve; o serviço reinicia.
2. Abra o site, cole uma mensagem de teste sem dados pessoais e confirme o veredito e o Histórico.
3. Troque o `[PREENCHER URL]` do topo do `README.md` pela URL do site.

## Mural (I7, desligado por padrão)

O mural só aparece no site com `VITE_MURAL_HABILITADO=1` (qualquer outro valor deixa desligado). Sem ela, o site não mostra
o link "Mural de golpes" nem o botão "Publicar alerta no mural", e `#/mural` abre a tela inicial.
Ligue a variável na Vercel **junto** com `MURAL_HABILITADO=true` no Render, e só depois de cumprir o
[`docs/MURAL-ATIVACAO.md`](../docs/MURAL-ATIVACAO.md). Para testar localmente: `VITE_API_SIMULADA=1 VITE_MURAL_HABILITADO=1 npm run dev -w web`.

A extensão não depende de CORS: com a permissão de host para a API, o Chrome libera o `fetch` do service worker
(ADR-0003; o popup só pede a análise por mensagem).
