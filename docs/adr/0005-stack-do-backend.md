---
status: accepted # proposed | accepted | superseded by ADR-XXXX
date: 2026-12-12
affects: [backend/**]
enforced-by: backend/package.json (dependências), npm run verify, testes com PGlite em backend/tests/
---

# ADR-0005 — Stack do backend: Fastify + zod, Drizzle + postgres, PGlite nos testes

## Contexto

O backend (ADR-0001) expõe a API de `specs/api.md`, guarda análises e tool calls e roda o agente. Precisa de validação de entrada
com erros padronizados, acesso a Postgres com migrações versionadas e testes de rota e de banco rápidos, sem infraestrutura
externa, que rodem igual no CI e na máquina da dupla.

## Opções

1. **Fastify + zod, Drizzle + `postgres`, PGlite nos testes** — Fastify tem `inject()` para testar rotas sem abrir porta; zod valida
   corpo, env e a saída do analisador; Drizzle dá tipos e migrações em SQL; PGlite é Postgres real em WASM, em processo. Custo: o
   driver de produção (`postgres`) e o dos testes (PGlite) são diferentes; o código usa o tipo comum `PgDatabase`.
2. **Express** — mais conhecido. Custo: sem validação nem tipagem de rota nativas, sem `inject()`, mais código de cola para erros
   e plugins.
3. **Prisma** — ORM completo com migrações. Custo: gerador de código e binário do motor, mais pesado, e o suporte a PGlite nos
   testes é pior que o do Drizzle.
4. **Docker (Postgres) nos testes** — fiel à produção. Custo: exige Docker instalado em cada máquina e no CI, testes mais lentos,
   estado compartilhado entre testes.

## Decisão

Opção 1. Fastify + zod pela validação e pelo `inject()`; Drizzle + `postgres` pelo SQL explícito e migrações simples; PGlite nos
testes para ter Postgres de verdade sem Docker. Cada teste de banco cria o seu PGlite e aplica as migrações de `backend/drizzle/`.

## Consequências

Mais fácil: testar rotas e banco em milissegundos, sem serviços externos; tipos de ponta a ponta; mesmas migrações em teste e produção.
Mais difícil: diferenças raras entre PGlite e Postgres real (extensões, concorrência entre conexões) não aparecem nos testes;
quem mexer em SQL específico deve conferir num Postgres real. Rever se o backend precisar de recursos que o PGlite não tenha
ou se o tempo de teste deixar de ser vantagem.
Dependências do agente (S3/S4): `@google/genai` (só em `llm/gemini.ts`, ADR-0002) e `tldts` (domínio registrável para o RDAP em
`consultar_registro`; a mesma biblioteca que o analyzer já usa, para as duas partes concordarem sobre `.com.br`). A rede das tools usa só
`node:http`/`node:https` com agent próprio, sem cliente HTTP externo.

## Como é garantida

`npm run verify` (testes de rota e de repositório usam `buildApp` e PGlite) e as dependências declaradas em `backend/package.json`;
trocar de stack quebra esses testes.
