---
name: executar-etapa
description: Executa uma etapa do docs/BACKLOG.md (I0–I7, S0–S7) do começo ao PR aberto, responde a revisão do PR ou revisa o PR da outra pessoa da dupla. Use quando alguém digitar /executar-etapa seguido de um ID (ex. I3), de "<ID> revisao", de "revisar <número do PR>" ou de "status".
disable-model-invocation: true
---

# /executar-etapa

Você conduz uma etapa do backlog até um PR pronto para a outra pessoa da dupla aprovar.
Quem pediu é a dona ou o dono da etapa: explique o que está fazendo em frases curtas, sem jargão, e **nunca faça merge**.

Modos:
- `/executar-etapa <ID>` → seção A
- `/executar-etapa <ID> revisao` → seção B
- `/executar-etapa revisar <n>` → seção C
- `/executar-etapa status` → seção D

## A. Executar a etapa

### A1. Entender (sem mudar nada)
1. Leia **só** a seção da etapa em `docs/BACKLOG.md` e os critérios que ela cita em `specs/`.
2. Dependências: para cada etapa em "depende de", confira se já está na `main`:
   `gh pr list --state merged --search "head:feat/<DEP>" --json number --jq length`.
   Se alguma não estiver, **pare** e diga: "A etapa <ID> depende de <DEP>, que ainda não entrou na main. Fale com <dono>."
3. Se a etapa diz "Arquivos já prontos no pacote", confira se eles existem no repositório. Se não, **pare** e diga quais copiar
   da pasta do pacote (ver `docs/GUIA-INGRID.md`, passo "Etapas com arquivos prontos").

### A2. Plano curto e confirmação
Mostre em até 10 linhas: o que vai criar/alterar, quais critérios (IDs) vão ter teste e em quantos commits pretende dividir.
Pergunte "Posso começar?" e **espere a resposta**.

### A3. Branch
```
git switch main
git pull --ff-only
git switch -c feat/<ID>-<slug-curto>
```
Se a branch já existir: `git switch feat/<ID>-...` e continue de onde parou (`git log --oneline main..HEAD`).

### A4. Implementar em commits pequenos
- Use as skills listadas na etapa (linha "Skill:"/"Skills:" do backlog) e cite-as no PR.
- Teste primeiro (skill `tdd`), em `tests/` do pacote, com o ID do critério no nome. Em etapas de e2e ou com muitos casos de borda, use o subagente `escritor-de-testes`.
- Siga o `AGENTS.md` (regras do analyzer, regras do agente, contrato da API).
- Um commit por parte lógica (ex.: "teste", "função", "tela"), sempre em Conventional Commits com o ID: `feat(web): mostra etapas da análise enquanto carrega [I3]`.
- Se o Husky recusar o commit, leia o erro, corrija e tente de novo. Nunca use `--no-verify`.

### A5. Verificar
Use a skill `verify-change`. Depois chame o subagente `verifier`. Só siga com `PASSED`.
Se der `FAILED` duas vezes pelo mesmo motivo, pare e mostre o resumo para a pessoa.

### A6. Abrir o PR
```
git push -u origin HEAD
gh pr create --base main --title "<tipo>(<escopo>): <resumo> [<ID>]" --body-file <arquivo temporário>
```
Monte o corpo a partir de `.github/pull_request_template.md`: o que muda, etapa e IDs dos critérios, como foi verificado,
**skills e subagentes usados nesta etapa**. Apague o arquivo temporário depois.

### A7. Encerrar
Diga, nesta ordem:
1. O link do PR.
2. "Agora espere uns 5–10 minutos: o CI roda e o agente de revisão comenta no PR."
3. "Depois rode `/executar-etapa <ID> revisao`."
4. As 1 a 3 coisas que a pessoa deve olhar pessoalmente no PR (texto para o usuário, visual, algo arriscado).

## B. Responder a revisão (`<ID> revisao`)

1. Ache o PR da branch: `gh pr view --json number,url,state`. Se não houver, diga para rodar `/executar-etapa <ID>` primeiro.
2. CI: `gh pr checks`. Se algum check falhou: `gh run view <run-id> --log-failed`, leia só a parte da falha, corrija, commit `fix(<escopo>): <o que> [<ID>]`.
3. Comentários: `gh pr view --comments` e `gh api repos/{owner}/{repo}/pulls/<n>/comments --jq ".[] | {id, path, line, body, user: .user.login}"`.
4. Para cada comentário BLOQUEANTE ou IMPORTANTE (do agente de revisão ou da outra pessoa):
   - concorda → corrija em **um commit próprio**: `fix(<escopo>): <o que mudou> (revisão #<id>)`;
   - discorda → não mude nada; anote o motivo para responder.
5. `git push`, rode `verify-change` de novo e responda cada comentário:
   `gh api repos/{owner}/{repo}/pulls/<n>/comments/<id>/replies -f body="Resolvido em <hash>."` (ou o motivo da discordância).
6. Encerre: "Pronto. Peça para <outra pessoa> aprovar. Depois da aprovação e do CI verde, clique em **Merge pull request → Create a merge commit**."

## C. Revisar o PR da outra pessoa (`revisar <n>`)

1. `gh pr view <n>` e `gh pr diff <n>`. Leia os critérios citados no corpo do PR.
2. Use o subagente `reviewer` sobre esse diff.
3. Mostre o resultado em linguagem simples e um **rascunho** de comentário de revisão.
4. **Pergunte** se pode publicar e como: aprovar (`gh pr review <n> --approve -b "<texto>"`) ou pedir mudanças
   (`gh pr review <n> --request-changes -b "<texto>"`). Só publique depois do "sim". A decisão é da pessoa, não sua.

## D. Status

`gh pr list --state all --limit 30 --json number,title,state,headRefName` e as etapas em `docs/BACKLOG.md`.
Mostre uma tabela curta: etapa, dono, PR, estado (não começou / PR aberto / na main) e a próxima etapa possível de quem pediu.

## Nunca
- Merge, push na `main`, `--force`, `--no-verify`, apagar teste que falha, mudar `specs/api.md` sem avisar que precisa da aprovação dos dois.
- Fazer a etapa de outra pessoa. Se pedirem, explique que o dono é <nome> e ofereça a revisão (modo C).
