# Guia da Ingrid — como tocar as suas etapas com o Claude Code

Oi, Ingrid! Este guia é para você executar as suas etapas sem precisar decorar nada. Em cada etapa você digita **um comando**
no Claude Code, confere o plano, e no fim tem um PR aberto. O Samuel revisa os seus PRs e você revisa os dele.

## O que mudou no Link Guard (resumo de 1 minuto)

A rubrica pede backend chamando um LLM, um agente com tools, banco, evals e produto com URL pública. Então:

- **A sua extensão continua** e o seu `analyzer.ts` vira o coração do projeto: ele roda na extensão **e** vira a tool `analisar_url` do agente.
- Entra um **site** (URL pública) onde a pessoa cola uma mensagem suspeita e recebe o veredito.
- O Samuel faz o **backend com o agente** (Gemini), os evals e o CI.
- O conteúdo do seu `CLAUDE.md` foi para o `AGENTS.md` (seção "Regras do analyzer"), e o `CLAUDE.md` agora só tem `@AGENTS.md`, como a rubrica pede.
  Mantivemos a sua regra de testes em `tests/` e os seus vereditos (`safe`, `suspicious`, `dangerous`).

## As suas partes (você é a dona e responde por elas na defesa)

| Etapa | O quê | Quando |
|---|---|---|
| **I0** | Evidência da dor + specs do usuário | 05/12 |
| **I1** | Transformar o repo em monorepo (`packages/analyzer`, `extension/`) | 06/12 |
| **I2** | Regras brasileiras no analyzer (`.com.br`, bancos, Pix, gov.br) | 07–08/12 |
| **I3** | Site: tela de análise + ADR-0003 | 09–10/12 |
| **I4** | Site: histórico e detalhe com as tool calls | 11/12 |
| **I5** | Testes e2e do site | 12/12 |
| **I6** | Botão "Analisar com IA" na extensão + site no ar (Vercel) | 13/12 |
| **I7** | Mural de golpes (extra) | 14–15/12 |

Detalhes e critérios de cada uma: [`BACKLOG.md`](BACKLOG.md).

---

## Preparação (uma vez só)

1. **Convide o Samuel** no repositório (é seu): Settings → Collaborators → Add people → papel **Admin**. Ele precisa de Admin para configurar o CI, os secrets e a proteção da `main`. Trabalhem os dois direto neste repositório (sem fork): em PR de fork o GitHub não entrega os secrets ao CI e os evals falham.
2. **Windows:** ligue o Modo de Desenvolvedor (Configurações → Sistema → Para desenvolvedores). Isso deixa o Claude Code enxergar a pasta `.agents/`.
3. No PowerShell:

```powershell
node --version          # precisa ser 22 ou mais
git --version
gh --version            # se não tiver: winget install GitHub.cli
gh auth login
claude --version        # Claude Code já logado

Set-Location C:\projetos
git clone -c core.symlinks=true https://github.com/iingridliveira/link-guard.git
Set-Location link-guard
npm install
npm test
```

> No Mac ou Linux é o mesmo, sem o passo 2 e sem o `-c core.symlinks=true`.

Se você já tem o repo clonado: `git pull` na `main` depois que o PR **S0** do Samuel entrar, e rode `npm install` de novo.

---

## Como executar uma etapa (sempre igual)

Abra o terminal na pasta `link-guard` e digite `claude`. Depois:

**1. Executar**
```
/executar-etapa I2
```
O Claude lê a etapa, confere se as dependências já entraram, mostra um plano curto e pergunta **"Posso começar?"**.
Leia o plano (é aqui que você entende o que vai ser feito, e isso vai cair na defesa) e responda "sim" ou peça ajustes.
No fim ele mostra o link do PR.

**2. Esperar 5–10 minutos.** O CI roda e o agente de revisão comenta no PR.

**3. Responder a revisão**
```
/executar-etapa I2 revisao
```
Ele corrige cada comentário em um commit próprio e responde no PR com o hash.

**4. Pedir aprovação ao Samuel.** Com a aprovação e o CI verde, no GitHub: **Merge pull request → Create a merge commit**.
(Não use "Squash": a rubrica olha os commits pequenos.)

Ver onde estamos a qualquer momento:
```
/executar-etapa status
```

### Etapa com arquivos prontos (só a I0)

A I0 já tem arquivos escritos no pacote que o Samuel te mandou (pasta `I0-dor-e-specs`). Antes do `/executar-etapa I0`:

```powershell
git switch main; git pull
git switch -c feat/I0-dor-e-specs
Copy-Item -Recurse -Force "<pasta do pacote>\I0-dor-e-specs\*" .
```

Leia as specs e ajuste o que quiser com as suas palavras. **A parte da dor é sua de verdade:** faça a entrevista (roteiro em
`docs/dor/README.md`), junte prints de mensagens de golpe (sem dados pessoais) e as respostas do formulário. Depois rode
`/executar-etapa I0` para ele revisar, commitar e abrir o PR.

---

## Revisar um PR do Samuel

A `main` exige a sua aprovação nos PRs dele (e a dele nos seus).

```
/executar-etapa revisar 12
```

O Claude usa o subagente `reviewer`, explica o que achou em linguagem simples e mostra um rascunho do comentário.
**Você decide** se aprova ou pede mudanças; ele só publica depois do seu "sim".

---

## Se algo der errado

| O que aparece | O que fazer |
|---|---|
| "depende de S2, que ainda não entrou na main" | Avise o Samuel; adiante outra etapa sua sem dependência pendente (`/executar-etapa status`). |
| Husky recusou o commit | Normal: o Claude lê o erro e corrige sozinho. Se ele travar, peça: "rode a skill verify-change e me mostre o resumo". |
| CI vermelho no PR | `/executar-etapa I3 revisao` (ele lê o log do CI e corrige). |
| Conflito com a `main` | Peça ao Claude: "atualize a branch com a main usando merge (sem rebase) e resolva os conflitos; me mostre o que mudou". |
| `/executar-etapa` não aparece | Confira se `.claude/skills` é um atalho para `.agents/skills` (`Get-ChildItem .claude -Force`). Se não for, rode `powershell -ExecutionPolicy Bypass -File tools\criar-links.ps1`. |
| A cota do Claude acabou | Pare e continue mais tarde; a etapa retoma de onde parou (a branch e os commits ficam salvos). |

## Para a defesa (17/12)

Cada pessoa responde sobre a parte de que é dona. Para as suas, saiba explicar:
- como o analyzer decide `safe` / `suspicious` / `dangerous` (score e razões) e por que o `.com.br` precisou do `tldts`;
- como o site mostra o veredito e as tool calls do agente (a linha do tempo no detalhe da análise);
- o que a extensão faz sozinha e quando chama a IA;
- um teste e2e e qual critério ele valida.
