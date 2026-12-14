# Backlog — Link Guard (entrega e Demo Day em 17/12)

Dupla: **Ingrid Oliveira** (`I`) e **Samuel** (`S`). Cada etapa é **um PR**, com dono, branch e critérios de aceite.
Quem não é dono do PR **revisa e aprova** (a `main` exige 1 aprovação humana + CI verde + agente de revisão).

Como executar uma etapa: no Claude Code, `/executar-etapa <ID>` (ex.: `/executar-etapa I2`). Guia da Ingrid: [`GUIA-INGRID.md`](GUIA-INGRID.md).

## Divisão

| Parte do produto                                              | Dona/dono                         | PRs            |
| ------------------------------------------------------------- | --------------------------------- | -------------- |
| Regras de detecção (`packages/analyzer`) e catálogo de marcas | **Ingrid**                        | I1, I2         |
| Extensão (`extension/`)                                       | **Ingrid**                        | I1, I6         |
| Site (`web/`): análise, histórico, detalhe, mural             | **Ingrid**                        | I3, I4, I7     |
| E2E do site                                                   | **Ingrid**                        | I5             |
| Evidência da dor e specs do usuário                           | **Ingrid** (entrevistas: os dois) | I0             |
| Harness (Husky, CI, revisão no PR, proteção da main)          | **Samuel**                        | S0             |
| API e banco (`backend/`)                                      | **Samuel**                        | S2             |
| Agente: loop, tools, prompts, evals, teste de injection       | **Samuel**                        | S1, S3, S4, S5 |
| Deploy do backend e do banco, custo                           | **Samuel**                        | S6             |
| README final, vídeo de pitch, defesa                          | os dois                           | —              |

## Cronograma

| Data     | Ingrid                                            | Samuel                                              |
| -------- | ------------------------------------------------- | --------------------------------------------------- |
| 05/12    | I0 dor e specs do usuário                         | S0 harness                                          |
| 06/12    | I1 monorepo (depois do S0)                        | S1 spec do agente, contrato da API, ADRs            |
| 07–08/12 | I2 regras brasileiras                             | S2 API e banco                                      |
| 09–10/12 | I3 tela de análise (API simulada até o S3 entrar) | S3 loop + tools locais; S4 tools de rede            |
| 11/12    | I4 histórico e detalhe                            | S5 evals                                            |
| 12/12    | I5 e2e                                            | revisa I3/I4/I5                                     |
| 13/12    | I6 extensão "Analisar com IA" + site no ar        | S6 backend no ar + custo                            |
| 14–15/12 | I7 mural (extra), README em inglês (extra)        | S7 API do mural (extra), feedback de quem tem a dor |
| 16/12    | vídeo de pitch e ensaio (os dois)                 |                                                     |
| 17/12    | entrega e Demo Day                                |                                                     |

Se até 13/12 o produto não estiver no ar, I7 e S7 são cortados.

## Regras para todas as etapas

- Branch `feat/<ID>-<slug>` a partir da `main` atualizada. Commits pequenos em Conventional Commits, mensagem com o que mudou e por quê.
- Testes em `tests/` de cada pacote, com o **ID do critério** no nome (`it("AL-02: ...")`).
- Antes de abrir o PR: skill `verify-change` + subagente `verifier`.
- PR com o template preenchido (critérios, skills/subagentes usados). Comentários do agente de revisão respondidos em commits seguintes.
- Merge com **"Create a merge commit"** (não use squash: a rubrica avalia os commits pequenos).

---

## Ingrid

### I0 · Dor e specs do usuário — `feat/I0-dor-e-specs`

- Arquivos já prontos no pacote (pasta `I0-dor-e-specs`): `docs/dor/README.md`, `specs/README.md`, `specs/001-analise-de-mensagem.md`, `specs/003-historico.md`, `specs/004-mural.md`.
- Skill: `escrever-spec`. Ler e ajustar as specs com as próprias palavras; preencher `docs/dor/README.md` com a pessoa entrevistada, evidências e custo.
- Aceite: dor nomeada, 2 evidências, custo estimado; specs com IDs AL-, HI-, MU-.

### I1 · Monorepo — `feat/I1-monorepo` (depende de S0)

- Mover `src/analyzer.ts` → `packages/analyzer/src/analyzer.ts` e `tests/analyzer.test.ts` → `packages/analyzer/tests/`.
- Mover o resto da extensão para `extension/` (`manifest.json`, `src/`, `scripts/build.mjs`); a extensão importa `@link-guard/analyzer`.
- Root vira npm workspaces (`packages/*`, `extension`, `web`, `backend`); scripts da raiz delegam aos workspaces (os nomes do AGENTS.md não mudam).
- Aceite: `npm run verify` e `npm run build -w extension` verdes; extensão carrega no Chrome igual a antes; os 15 testes passam.

### I2 · Regras brasileiras no analyzer — `feat/I2-regras-br` (depende de I1)

- Domínio registrável correto para `.com.br`, `.gov.br` etc. (usar `tldts`; hoje `itau.com.br` vira `com.br`).
- `data/brands.json` com bancos, carteiras, gov.br, Receita, Correios e varejistas do Brasil (domínios oficiais + fonte), usado no lugar de `KNOWN_BRANDS`.
- Palavras-isca em português (`seguro`, `pix`, `atualizacao`, `regularizar`) para combosquatting.
- IDN legítimo (`açaí.com.br`) não pode virar `dangerous` só por ser IDN.
- Skill: `tdd`.
- Exportar `analyzeUrlForAgent(url)` com resultado serializável (vai virar a tool `analisar_url` do Samuel).
- Aceite: testes AL-02, AL-03, AL-04 em `packages/analyzer/tests/`; nenhum teste antigo removido.

### I3 · Tela de análise — `feat/I3-tela-analise` (depende de I1 e S1)

- Skills: `frontend-ui-engineering`, `tdd`, `write-adr`.
- `web/` com React + Vite + TypeScript. Fluxo: colar mensagem → carregando com etapas → veredito (classificação, confiança, marca, motivos, recomendação) → erro com "Tentar de novo".
- Usa o contrato `specs/api.md`. Enquanto o S3 não estiver na `main`, usa a API simulada (`VITE_API_SIMULADA=1`).
- Acessível (rótulos, foco, contraste) e responsiva. Nenhuma chave de API no `web/`.
- ADR-0003 com a skill `write-adr`: por que React + Vite e como a extensão fala com a API.
- Aceite: AL-05, AL-06, AL-10 com testes; `npm run check:sem-segredos-no-front` verde.

### I4 · Histórico e detalhe — `feat/I4-historico` (depende de I3 e S2)

- Skill: `frontend-ui-engineering`.
- Lista das análises (HI-02), detalhe com a linha do tempo das tool calls (HI-03), apagar (HI-06), erro de banco (HI-04).
- `X-Cliente-Id` gerado e guardado no navegador (HI-05).

### I5 · E2E do site — `feat/I5-e2e` (depende de I4)

- Playwright em `e2e/` com o subagente `escritor-de-testes`: AL-01, AL-05, AL-06, AL-07, AL-10, HI-02, HI-03, cada teste com o ID no nome.
- Backend com `LLM_PROVIDER=falso` (determinístico).

### I6 · Extensão chama a IA + site no ar — `feat/I6-extensao-ia` (depende de S6)

- Skills: `frontend-ui-engineering`, `security-and-hardening` (permissão de host mínima).
- No popup, para links `suspicious`/`dangerous`: botão "Analisar com IA" que chama `POST /api/analises` e mostra o veredito.
- Permissão de host só para a URL da API. Nenhuma chave na extensão.
- Deploy do `web/` na Vercel com `VITE_API_URL` de produção; URL no README.

### I7 · Mural (extra) — `feat/I7-mural` (depende de S7)

- Tela de publicação com revisão do texto e "Confirmar publicação" (MU-01, MU-02) e tela do mural (MU-04).

## Samuel

### S0 · Harness e contexto — `feat/S0-harness`

- Arquivos já prontos no pacote (pasta `S0-harness`): `AGENTS.md`, `CLAUDE.md` (substitui o antigo), `README.md` (mantém o texto da Ingrid e acrescenta as seções da rubrica), `.agents/`, `.claude/settings.json`, `.gemini/`, `.github/`, `tools/`, `.env.example`, `.gitignore`, `CREDITOS.md`, `docs/BACKLOG.md`, `docs/GUIA-INGRID.md`.
- Skill: `setup-pre-commit`. Tarefa para o agente: ESLint (flat config) + Prettier; Husky com `pre-commit` (lint-staged + typecheck) e `commit-msg` (commitlint, Conventional Commits);
  scripts `lint`, `verify`, `check:sem-segredos-no-front` funcionando com a estrutura atual da Ingrid (antes do I1).
- O conteúdo do `CLAUDE.md` antigo da Ingrid foi incorporado ao `AGENTS.md` (seção "Regras do analyzer").
- Aceite: CI verde neste PR; commit fora do padrão é recusado localmente.

### S1 · Spec do agente, contrato da API e ADRs — `feat/S1-spec-agente`

- Arquivos já prontos no pacote (pasta `S1-spec-agente`): `specs/002-agente.md`, `specs/api.md`, `evals/README.md`, `docs/adr/`.
- Skill: `escrever-spec` (para ajustar `002-agente.md` e `api.md`).
- Conferir na documentação atual: modelo Flash do Gemini, limites da camada gratuita e preço; anotar no ADR-0002.

### S2 · API e banco — `feat/S2-api-banco` (depende de I1)

- Skills: `fastify-best-practices`, `security-and-hardening`, `tdd`.
- `backend/`: Fastify + zod, rotas de `specs/api.md`, erros padronizados, CORS, `X-Cliente-Id`. Drizzle + Postgres, tabelas `analises` e `tool_calls`, migrações.
- Aceite: AL-07, AL-08, HI-01, HI-04, HI-06 com testes.

### S3 · Loop do agente + tools locais — `feat/S3-loop-agente` (depende de S2 e I2)

- `backend/src/agent/`: `loop.ts`, `tipos.ts`, `llm/gemini.ts`, `llm/falso.ts`, `llm/precos.ts`, `prompts/sistema.md`.
- Skill `nova-tool` (arquivo pronto na pasta `S3-skill-nova-tool`; entra neste PR): tools `registrar_veredito`, `analisar_url` (usa `analyzeUrlForAgent` da Ingrid), `buscar_marca`.
- Aceite: AG-01, AG-02, AG-03, AG-05, AG-06, AG-10, AG-11, AG-12 com LLM falso.

### S4 · Tools de rede + prompt injection — `feat/S4-tools-rede` (depende de S3)

- Skills: `nova-tool`, `security-and-hardening`.
- `rede-segura.ts` (AL-09, AG-13); `consultar_registro` (RDAP), `consultar_certificados` (crt.sh), `ler_pagina`.
- Teste automatizado de prompt injection via conteúdo de `ler_pagina` (AG-07, AG-08).

### S5 · Evals — `feat/S5-evals` (depende de S4)

- Runner + casos E01–E07 + fixtures (ver `evals/README.md`), rodando no CI. Um eval que falhar e for corrigido vira PR próprio citando o eval.

### S6 · Backend no ar + custo — `feat/S6-deploy` (depende de S5)

- Render (backend) + Neon (Postgres), migração no start, CORS para o domínio da Vercel, healthcheck.
- README: seção de custo por mês com o custo médio por análise medido no log.

### S7 · API do mural (extra) — `feat/S7-mural-api` (depende de S6)

- Rotas do mural, remoção de dados pessoais (MU-03), publicação só com confirmação explícita (MU-02).
- Permanece desligado por padrão (`MURAL_HABILITADO=false`); antes de habilitar em produção, cumprir o gate operacional e runbook de retirada em [`docs/MURAL-ATIVACAO.md`](MURAL-ATIVACAO.md).
