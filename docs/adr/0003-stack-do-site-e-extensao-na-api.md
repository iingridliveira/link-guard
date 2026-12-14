---
status: proposed # proposed | accepted | superseded by ADR-XXXX
date: 2026-12-12
affects: [web/**, extension/src/background.ts, extension/manifest.json]
enforced-by: web/tests/ (Vitest + Testing Library), npm run check:sem-segredos-no-front, web/tests/api.test.ts (X-Cliente-Id e API-08); extension/tests/service-worker.test.ts e extension/tests/manifest.test.ts
---

# ADR-0003 — Stack do site (React + Vite) e como a extensão fala com a API

## Contexto

O I3 cria o site: a pessoa cola uma mensagem e recebe o veredito explicado (AL-05, AL-06, AL-10). A tela tem estados
(inicial, carregando com etapas, resultado, erro com nova tentativa e contagem do `Retry-After`) e precisa ser acessível e
responsiva. O site precisa rodar as regras do `@link-guard/analyzer` no navegador (etapa "verificação rápida", API simulada)
e não pode ter chave nem SDK de LLM (ADR-0001). O I4 (histórico) e o I6 (extensão chamando o agente) vêm depois e reaproveitam
o que for decidido aqui. Prazo curto e dupla pequena: a escolha precisa ter teste de componente simples e build rápido.

## Opções

1. **React + Vite + TypeScript**, testes com Vitest + Testing Library em jsdom. Vite já resolve o workspace
   `@link-guard/analyzer` (TS e JSON) sem configuração; o Vitest é o mesmo executor do resto do monorepo.
   Custo: ~70 KB gzip de React no bundle; mais uma versão do Vitest no workspace `web/` (a raiz ainda está na 2).
2. **TypeScript puro (sem framework)**, como o popup da extensão, com esbuild. Custo: estados e foco escritos à mão;
   teste de componente sem Testing Library fica verboso; o I4 (lista, detalhe, exclusão) multiplica esse custo.
3. **Next.js / framework com servidor.** Custo: servidor próprio para o site, que não precisa dele (a API é o backend
   Fastify); mais um lugar onde alguém poderia colocar a chave do LLM, contra o ADR-0001.

Para a extensão falar com a API:

- **A. Pelo service worker (`background.ts`)**, com `host_permissions` para a URL da API. O content script e o popup pedem a
  análise por mensagem (`chrome.runtime.sendMessage`); só o service worker faz `fetch`. Com a permissão de host, o pedido
  não depende do CORS do backend nem da origem da página aberta.
- **B. Direto do content script.** Custo: o `fetch` sai com a origem da página visitada, então o backend teria de aceitar
  qualquer origem no CORS, e a página poderia observar a chamada.

## Decisão

Opção 1 (React + Vite + TypeScript) para o site e opção A para a extensão. O site é só cliente estático do backend,
consome o analyzer como pacote do workspace e escolhe a API por env: `VITE_API_URL` ou `VITE_API_SIMULADA=1`.
A extensão envia a URL do link como `texto` em `POST /api/analises` (API-05), com o próprio `X-Cliente-Id` guardado em
`chrome.storage.local`, e mostra o resultado com as mesmas regras de AL-10/API-08/API-09 do site.

## Consequências

- Mais fácil: estados e foco da tela em componentes pequenos; testes de AL-05/06/10 e API-08/09 sem navegador real;
  o I4 reaproveita `web/src/api/` e os componentes de veredito e erro.
- Mais difícil: o site depende do build do Vite (`npm run build -w @link-guard/web`); duas versões do Vitest convivem até
  a raiz ser atualizada.
- Cada cliente tem o próprio `X-Cliente-Id`: o histórico do site não mostra análises da extensão (limitação aceita em
  `specs/api.md`).
- Rever no I6: a URL da API na extensão (env do build) e o `host_permissions` do `manifest.json`; e, no deploy (S6/S7),
  `CORS_ORIGENS` com a origem pública do site.

## Como é garantida

- `npm run check:sem-segredos-no-front` (CI `verificar`): falha se `web/` ou `extension/` importar SDK de LLM ou citar `*_API_KEY`.
- `web/tests/api.test.ts`: o cliente envia `X-Cliente-Id` e só oferece nova tentativa nos códigos da API-08.
- `web/tests/tela-analise.test.tsx` (API-09): HTML vindo do agente aparece como texto; nenhum `<img>` é criado.
- Extensão: `extension/tests/service-worker.test.ts` (I6) confere que o `fetch` sai do service worker com a URL como `texto`
  (API-05) e o `X-Cliente-Id` do `chrome.storage.local`, e que o cliente do popup só envia mensagem, sem `fetch`.
  `extension/tests/manifest.test.ts` confere o `host_permissions` só com a origem da API.
