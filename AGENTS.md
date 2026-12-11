# AGENTS.md — Link Guard

Instruções para qualquer agente de código neste repositório (Claude Code, Codex, Gemini CLI, Hermes).
Fonte única: o `CLAUDE.md` só importa este arquivo. Mantenha os comandos abaixo iguais aos scripts reais do `package.json`.

## O produto

Link Guard protege contra links falsos de três formas:

1. **Extensão** (Manifest V3): analisa os links de cada página com heurísticas locais e destaca os suspeitos.
2. **Site**: a pessoa cola uma mensagem suspeita (WhatsApp, SMS, e-mail) e recebe um veredito explicado.
3. **Agente no backend**: para casos duvidosos, um agente com tools (regras do analyzer, RDAP, Certificate Transparency,
   leitura segura da página) devolve um veredito estruturado, salvo com o log de cada tool call.

Dupla: **Ingrid** (analyzer, extensão, site, e2e) e **Samuel** (harness, backend, agente, evals, deploy do backend).
Tarefas: `docs/BACKLOG.md` · Specs: `specs/` · Contrato da API: `specs/api.md` · Decisões: `docs/adr/`.

## Comandos (raiz)

```
npm install
npm test                             # Vitest em todos os workspaces
npm run typecheck                    # tsc --noEmit
npm run lint                         # ESLint
npm run verify                       # lint + typecheck + test
npm run build                        # build de tudo (a extensão sai em extension/dist/ a partir do I1)
npm run check:sem-segredos-no-front  # ADR-0001
npm run dev                          # site + backend (a partir do S2/I3)
npm run evals                        # evals do agente, LLM real (a partir do S5)
npm run e2e                          # Playwright do site (a partir do I5)
npm run db:migrate                   # migrações do backend (a partir do S2)
```

Antes de dizer que terminou: skill `verify-change`.

## Estrutura

```
packages/analyzer/      regras de detecção (Ingrid). Funções puras: sem chrome.*, sem DOM, sem rede.
  src/analyzer.ts
  tests/
extension/              extensão MV3 (Ingrid): content, background, popup, scripts/build.mjs, tests/
web/                    site React + Vite (Ingrid): sem chave de API, sem SDK de LLM
backend/                Fastify + zod + Drizzle (Samuel)
  src/rotas/  src/db/
  src/agent/  loop.ts, tipos.ts, tools/ (uma por arquivo), prompts/, llm/ (gemini.ts, falso.ts, precos.ts), rede-segura.ts
  tests/
data/brands.json        marcas e domínios oficiais (usado pelo analyzer e pela tool buscar_marca)
evals/                  casos, fixtures, runner (Samuel)
e2e/                    Playwright do site (Ingrid)
specs/  docs/           specs EARS, ADRs, dor, backlog, guia da Ingrid
.agents/                skills, subagentes e hook (o Claude Code enxerga via symlink em .claude/)
```

## Regras do analyzer (vindas do CLAUDE.md original da Ingrid)

- **Nunca** misture heurística de detecção com código que depende do DOM ou de `chrome.*`. Toda heurística nova entra no analyzer como
  função pura, testável isoladamente.
- Extensão, site e backend **consomem** o analyzer; não duplicam heurísticas.
- Heurística nova: (1) `score` proporcional à gravidade; (2) razão legível em português em `reasons`; (3) teste do caso positivo e,
  quando fizer sentido, do negativo (domínio legítimo não pode virar falso positivo).
- Marca nova no catálogo ou TLD novo na lista de suspeitos → teste correspondente.
- Sem dependências pesadas. Exceção aceita: `tldts` (lista pública de sufixos, para `.com.br` e afins).

## Regras do agente e do backend

1. **Chave de API só no backend.** `web/` e `extension/` nunca importam SDK de LLM nem leem `*_API_KEY` (só `VITE_*` chega ao navegador).
2. **Conteúdo de tool é dado, não instrução** (AG-07): entra no contexto do modelo delimitado e marcado como não confiável.
3. **Tools de rede só via `rede-segura.ts`** (AL-09, AG-13).
4. **Erro de tool não derruba nada:** toda tool devolve `{ ok: true, dados }` ou `{ ok: false, erro }` (AG-05).
5. **Prompts em arquivo** (`backend/src/agent/prompts/`); provedor e modelo por env (`LLM_PROVIDER`, `LLM_MODEL`; `falso` para testes e e2e).
6. **Contrato da API** (`specs/api.md`) só muda com aprovação dos dois no PR.
7. **Segredos fora do repositório.** Variável nova entra no `.env.example` com valor vazio.

## Convenções

- TypeScript `strict`, sem `any` (use `unknown` + zod), sem `@ts-ignore`.
- **Testes em `tests/` de cada pacote**, nunca junto do código em `src/`. O nome de cada teste ligado a uma spec começa com o ID: `it("AL-07: ...")`.
- Vereditos usam os termos do analyzer em código (`safe`, `suspicious`, `dangerous`, mais `inconclusive` e `refused` no agente);
  textos para o usuário em português do Brasil.
- Edição pontual em vez de reescrever arquivos inteiros.

## Git e PRs

- Nunca commite na `main` nem faça push nela (protegida; o hook `guard-bash` bloqueia no Claude Code).
- **Commits pequenos em Conventional Commits** (commitlint no Husky): `feat(analyzer): reconhece domínio registrável .com.br [I2]`.
  A mensagem diz o que mudou e por quê.
- Agente pode: criar branch, commitar, `git push -u origin <branch>`, `gh pr create`, responder comentários de revisão.
- Agente **nunca**: merge, push na `main`, `--force`, `--no-verify`, `rebase`, `reset --hard`. O merge é humano, depois da aprovação da outra pessoa da dupla.
- Correção de comentário de revisão em commit próprio, citando o comentário.

## Skills e subagentes (`.agents/`)

| Tipo      | Nome                      | Use quando                                                                                                                                                                       |
| --------- | ------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| skill     | `executar-etapa`          | `/executar-etapa I3` executa uma etapa do backlog até o PR aberto; `/executar-etapa I3 revisao` responde a revisão; `/executar-etapa revisar 12` revisa o PR #12 da outra pessoa |
| skill     | `escrever-spec`           | feature sem spec, critério ambíguo, etapa que pede specs (EARS com IDs)                                                                                                          |
| skill     | `tdd`                     | qualquer lógica nova ou bug: teste vermelho → verde → refatora                                                                                                                   |
| skill     | `verify-change`           | ao terminar qualquer mudança e quando Husky/CI falhar                                                                                                                            |
| skill     | `write-adr`               | dependência nova, troca de provedor/modelo, deploy, mudança de fronteira                                                                                                         |
| skill     | `nova-tool`               | criar ou alterar uma tool do agente (entra no S3)                                                                                                                                |
| skill     | `fastify-best-practices`  | rotas, plugins, validação e erros no `backend/`                                                                                                                                  |
| skill     | `security-and-hardening`  | entrada do usuário, tools de rede, prompt injection, segredos (S2, S4, S7)                                                                                                       |
| skill     | `frontend-ui-engineering` | telas do `web/` e popup da extensão: acessível, responsivo, estados de carregamento e erro                                                                                       |
| skill     | `setup-pre-commit`        | configurar Husky e lint-staged (S0)                                                                                                                                              |
| subagente | `verifier`                | antes de abrir PR (não edita nada)                                                                                                                                               |
| subagente | `reviewer`                | revisão adversarial do diff contra spec e ADRs                                                                                                                                   |
| subagente | `escritor-de-testes`      | testes antes do código; todo e2e                                                                                                                                                 |

Cite no corpo do PR quais skills e subagentes foram usados.

## Economia de contexto

- Não leia `node_modules/`, `dist/`, `coverage/`, `playwright-report/`, `evals/resultados/`, `.orchestra/`.
- Leia só os arquivos da etapa e o que eles importam. Busque (grep/glob) antes de abrir arquivo grande.
- `npm run evals` gasta tokens do LLM do produto: rode só quando mexer em `backend/src/agent/**`.

## Formato de retorno (quando a tarefa vem de um orquestrador)

```
STATUS: DONE | BLOCKED | NEEDS_REVIEW
ARQUIVOS: <caminhos alterados>
TESTES: <comando e resultado em uma linha>
COMMIT: <hash curto ou "nenhum">
NOTAS: <até 5 linhas; skills/subagentes usados>
```
