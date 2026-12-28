# Link Guard

Todo dia, ataques de phishing escondem seu verdadeiro destino atrás de links que parecem confiáveis, e a maioria das pessoas não tem como perceber isso antes de clicar — o Link Guard é uma extensão de navegador que analisa cada link de uma página e sinaliza, visualmente, os que parecem falsos ou suspeitos.

Agora o Link Guard também tem um **site** onde qualquer pessoa cola uma mensagem suspeita (WhatsApp, SMS, e-mail) e um **agente de IA**
explica, em linguagem simples, se o link é golpe, por quê e o que fazer.

**Produto no ar:** [link-guard-eta.vercel.app](https://link-guard-eta.vercel.app/) · Projeto final da Especialização em Desenvolvimento com IA — Programadores do Amanhã

## Equipe e quem fez o quê

| Parte                                                          | Dona/dono                                                                  | Etapas (PRs)           |
| -------------------------------------------------------------- | -------------------------------------------------------------------------- | ---------------------- |
| Regras de detecção (`packages/analyzer`), catálogo de marcas   | **Ingrid Oliveira** ([@iingridliveira](https://github.com/iingridliveira)) | I1, I2                 |
| Extensão de navegador                                          | **Ingrid Oliveira**                                                        | versão inicial, I1, I6 |
| Site: análise, histórico, mural; e2e                           | **Ingrid Oliveira**                                                        | I3, I4, I5, I7         |
| Evidência da dor e specs do usuário                            | **Ingrid Oliveira** (entrevistas com o Samuel)                             | I0                     |
| Harness: Husky, CI, revisão por agente, proteção da main       | **Samuel Kepler** ([@Samuel-Kepler](https://github.com/Samuel-Kepler))     | S0                     |
| Backend, banco e deploy do backend                             | **Samuel**                                                                 | S2, S6                 |
| Agente: loop, tools, prompts, evals, teste de prompt injection | **Samuel**                                                                 | S1, S3, S4, S5         |
| README, vídeo de pitch                                         | os dois                                                                    | —                      |

Cada PR é revisado pela outra pessoa da dupla e por um agente de revisão no CI. Plano completo: [`docs/BACKLOG.md`](docs/BACKLOG.md).

## 1. Problema

- **Quem tem a dor:** quem recebe links de golpe, principalmente pelo WhatsApp, e não tem a quem perguntar na hora; e a pessoa da
  família que os outros procuram para conferir.
- **Como confirmamos:** uma entrevista (com o Samuel, integrante da dupla), um formulário com 3 respostas e o print de uma vaga
  suspeita. A amostra é pequena e não permite estimar a demanda.
- **Quanto custa hoje:** quem respondeu leva de 1 a 10 minutos por mensagem. Há um relato de perda de cerca de R$ 100 para um número
  clonado de loja de gás.

Detalhes, limitações e dados nacionais com fonte: [`docs/dor/README.md`](docs/dor/README.md).

## 2. Solução

### Extensão (heurísticas locais em toda página; rede só no "Analisar com IA")

- Escaneia todos os links (`<a href="...">`) da página atual.
- Aplica heurísticas de segurança para calcular um score de suspeita e um veredito (`safe`, `suspicious`, `dangerous`), entre elas:
  - endereços IP no lugar de domínio;
  - domínios em punycode ou com mistura de alfabetos (ataques de homoglifos);
  - encurtadores de link conhecidos;
  - o truque clássico de `@` na URL (`https://banco-real.com@site-malicioso.com`);
  - excesso de subdomínios;
  - typosquatting e personificação de marcas conhecidas (ex.: `paypa1.com`, `paypal-seguro.com`);
  - divergência entre o texto exibido do link e o destino real.
- Destaca com um contorno os links suspeitos ou perigosos diretamente na página, sem mudar o texto nem o destino deles.
- Mostra os motivos no popup da extensão e no badge do ícone da barra de ferramentas.
- Para links suspeitos ou perigosos, o botão **"Analisar com IA"** do popup envia só aquele link ao backend
  (`POST /api/analises`) e mostra o veredito do agente. A extensão não tem chave nenhuma e só tem permissão de host
  para a origem da API.

### Site + agente (para a mensagem que chegou no celular)

1. A pessoa cola a mensagem inteira.
2. O backend extrai o link e o agente decide quais verificações fazer.
3. O veredito aparece com classificação, confiança, marca imitada, motivos e recomendação.
4. Cada análise fica no histórico, com a linha do tempo das verificações do agente.

Specs com critérios de aceite: [`specs/`](specs/) · Contrato da API: [`specs/api.md`](specs/api.md).

## 3. Arquitetura

```mermaid
flowchart LR
    U([Pessoa]) --> E[Extensão MV3]
    U --> W[Site React + Vite<br/>Vercel]
    E -- analyzer local --> A[packages/analyzer]
    E -- "Analisar com IA" --> B
    W -- "POST /api/analises" --> B[Backend Fastify<br/>Render]
    B --> L[Loop do agente]
    L <--> M[(LLM · provedor e modelo por env)]
    L --> T1[analisar_url] --> A
    L --> T2[buscar_marca]
    L --> T3[consultar_registro · RDAP]
    L --> T4[consultar_certificados · crt.sh]
    L --> T5[ler_pagina · rede segura]
    L --> T6[registrar_veredito · schema zod]
    B --> D[(Postgres · Neon<br/>análises + tool calls)]
```

## 4. O agente

| Requisito                                                      | Onde está                                                                                                   |
| -------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------- |
| Tools próprias com nome, description e schema                  | `backend/src/agent/tools/` (uma por arquivo, schema zod)                                                    |
| Loop: modelo → tool call → execução → resultado → nova decisão | `backend/src/agent/loop.ts`                                                                                 |
| Parada e limite de iterações                                   | `registrar_veredito` ou `AGENT_MAX_ITERATIONS` (8) → `inconclusive`                                         |
| Saída estruturada usada pelo sistema                           | schema `Veredito`, salvo na tabela `analises`                                                               |
| Erro de tool tratado                                           | tools devolvem `{ ok: false, erro }`; o loop segue                                                          |
| Conteúdo de tool é dado                                        | `ler_pagina` marca o conteúdo como não confiável; teste automatizado de prompt injection                    |
| Prompts em arquivo; provedor e modelo por env                  | `backend/src/agent/prompts/`; `LLM_PROVIDER`, `LLM_MODEL`                                                   |
| Log de cada tool call, custo e latência                        | tabela `tool_calls` + tokens, custo e latência por análise                                                  |
| Evals                                                          | `npm run evals`, 8 casos (E01 a E08) com pass/fail, incluindo recusa ([`evals/README.md`](evals/README.md)) |

## 5. Stack

TypeScript em tudo · Extensão: Manifest V3 + esbuild · Site: React + Vite · Backend: Node 22 + Fastify + zod + Drizzle ·
Banco: Postgres (Neon) · LLM: API compatível com a da Anthropic (Cosmos Pro, `claude-haiku-5-5`); Gemini como alternativa, por env · Testes: Vitest, Playwright, evals próprios ·
Harness: ESLint, tsc, Husky, commitlint, GitHub Actions, agente de revisão. Decisões em [`docs/adr/`](docs/adr/).

## 6. Como rodar

```powershell
git clone -c core.symlinks=true https://github.com/iingridliveira/link-guard.git
Set-Location link-guard
Copy-Item .env.example .env     # preencha DATABASE_URL e LLM_PROVIDER (veja abaixo)
npm ci
npm run verify
npm run db:migrate               # cria as tabelas; repita quando houver migração nova
npm run dev                      # site em http://localhost:5173, API em http://localhost:3333
```

Precisa do **Node 22.21 ou mais novo da linha 22** (o CI usa o do [`.nvmrc`](.nvmrc)) e de um **Postgres vazio** para desenvolvimento.
Com Docker, este comando cria um:

```powershell
docker run -d --name link-guard-dev -p 5432:5432 -e POSTGRES_PASSWORD=dev -e POSTGRES_DB=guardiao postgres:16
# no .env: DATABASE_URL=postgres://postgres:dev@localhost:5432/guardiao
```

No `.env`, escolha o provedor de IA:

- `LLM_PROVIDER=falso`: sem chave e sem custo, com respostas fixas. É o melhor para o primeiro teste.
- `LLM_PROVIDER=anthropic`: exige `ANTHROPIC_API_KEY` e, num provedor compatível, `ANTHROPIC_BASE_URL`.
- `LLM_PROVIDER=gemini`: exige `GEMINI_API_KEY`.

### Instalar a extensão sem programar (Chrome, Edge ou Brave)

A extensão ainda não está na Chrome Web Store. Enquanto isso, ela é instalada a partir de um arquivo ZIP já pronto,
que conversa com o backend publicado no Render.

1. Baixe o arquivo `link-guard-extensao.zip` na release mais recente, na página
   [Releases](https://github.com/iingridliveira/link-guard/releases) do repositório. Se a página ainda não tiver nenhuma
   release, gere o ZIP no seu computador (comando abaixo). O ZIP é gerado pelo workflow
   **Release da extensão** (`.github/workflows/release-extensao.yml`), a partir do build de produção.
   Para gerar o mesmo ZIP no seu computador: `npm run build:prod -w extension && npm run empacotar -w extension`
   (sai em `extension/link-guard-extensao.zip`).
2. Clique com o botão direito no arquivo e escolha **Extrair tudo**. Guarde a pasta extraída num lugar fixo
   (por exemplo, `Documentos\link-guard-extensao`): se ela for apagada, a extensão para de funcionar.
3. No navegador, abra `chrome://extensions` (no Edge, `edge://extensions`).
4. Ative o **Modo do desenvolvedor**, no canto superior direito (no Edge, no menu da esquerda).
5. Clique em **Carregar sem compactação** e escolha a pasta extraída, a que tem o arquivo `manifest.json` dentro.
   Se aparecer "Manifesto ausente", você escolheu a pasta de fora: entre uma pasta a mais.
6. Clique no ícone de quebra-cabeça da barra do navegador e no alfinete ao lado de **Link Guard** para fixar o
   escudo na barra.

**Como usar:** abra qualquer página com links. Os suspeitos ganham um contorno, e o número de alertas aparece no
ícone. Clique no ícone para ver os motivos e, se quiser, em **Analisar com IA**. A primeira análise depois de um
tempo sem uso pode falhar enquanto o servidor acorda; clique em **Tentar de novo**.

**Para atualizar:** baixe o ZIP novo, substitua a pasta e clique em **↻ Recarregar** no cartão do Link Guard em
`chrome://extensions`.

**Para remover:** em `chrome://extensions`, clique em **Remover** no cartão do Link Guard.

### Instalar a extensão a partir do código (modo desenvolvedor)

1. Rode `npm run build -w extension` (API local em `http://localhost:3333`) ou `npm run build:prod -w extension`
   (backend no Render). Para outra API, use `LINK_GUARD_API_URL=https://... npm run build -w extension`.
2. Abra `chrome://extensions` (ou equivalente no seu navegador baseado em Chromium).
3. Ative o "Modo do desenvolvedor".
4. Clique em "Carregar sem compactação" e selecione a pasta `extension/dist/`.

## 7. Custo estimado por mês

| Item    | Plano de demo                                       | Custo mensal no plano indicado                                   |
| ------- | --------------------------------------------------- | ---------------------------------------------------------------- |
| Site    | [Vercel Hobby](https://vercel.com/docs/plans/hobby) | US$ 0, dentro dos limites do plano                               |
| Backend | [Render Free](https://render.com/docs/free)         | US$ 0, dentro dos limites; a instância pode dormir quando ociosa |
| Banco   | [Neon Free](https://neon.com/pricing)               | US$ 0, dentro dos limites do plano                               |
| LLM     | Cosmos Pro (`claude-haiku-5-5`)                     | Tarifa não confirmada; consumo estimado abaixo                   |

Na rodada real E01–E08 de 12/12/2026, com o limite de 20 s da API, passaram **7 de 8** casos. O log registrou **87.623 tokens de entrada** e **1.829 de saída**, contando também a tentativa que falhou: média de ~10.953 de entrada e ~229 de saída por tentativa, ou ~11,2 mil tokens no total. Mil tentativas semelhantes por mês consumiriam cerca de **11,2 milhões de tokens**; é uma projeção de uma amostra pequena, não um teto.

Com as tarifas do provedor em US$ por milhão de tokens, calcule o custo médio por tentativa como `(10.953 × tarifa de entrada + 229 × tarifa de saída) / 1.000.000` (números com separador de milhares). Multiplique pelo volume mensal estimado. Configure as duas tarifas em `LLM_PRECO_ENTRADA_USD_1M` e `LLM_PRECO_SAIDA_USD_1M` quando estiverem disponíveis; o zero do log sem tarifa cadastrada **não** significa que a análise foi grátis.

Veja os guias de deploy do [backend](backend/DEPLOY.md) e do [site](web/DEPLOY.md).

## 8. Como trabalhamos

- **Specs primeiro** (EARS, com IDs), **contrato da API** combinado entre os dois, **ADRs** para decisões reais.
- Cada etapa do backlog vira um PR, executado com o Claude Code pela skill `/executar-etapa` ([guia](docs/GUIA-INGRID.md)).
- **Husky** (lint, typecheck, commitlint) · **CI** (lint, typecheck, testes, build, evals, e2e, scan de segredos, `npm audit`) ·
  **agente de revisão** comentando nos PRs · **main protegida** (CI verde + aprovação da outra pessoa da dupla).
- Skills e subagentes do projeto em [`.agents/`](.agents/) (`executar-etapa`, `verify-change`, `write-adr`, `nova-tool`;
  `verifier`, `reviewer`, `escritor-de-testes`).
- O Samuel coordenou as etapas dele com o Hermes Agent chamando Claude Code, Codex e Gemini CLI.

## 9. Limitações e próximos passos

- Páginas que mostram conteúdo diferente para robôs podem enganar `ler_pagina`.
- O link vai ao servidor só quando a pessoa pede a análise com IA.
- Próximo passo: IA rodando no próprio navegador (reconhecimento de logo), estudada na pesquisa inicial.

## Créditos

Ver [`CREDITOS.md`](CREDITOS.md).
