---
status: proposed
date: 2026-12-04
affects: [backend/src/agent/**]
enforced-by: testes unitários do loop com LLM falso + evals no CI
---

# ADR-0002 — Provedor de LLM, loop próprio e veredito como tool final

## Contexto

A rubrica pede loop visível no código, provedor e modelo por variável de ambiente e saída estruturada que vira dado do sistema.
O custo por análise precisa ser baixo, porque o produto é gratuito para o usuário.

## Opções

1. **Framework de agentes (ex.: SDKs com loop embutido).** Menos código. Custo: o loop fica escondido na biblioteca.
2. **Loop próprio + adaptador fino por provedor.** `loop.ts` é independente de provedor; `llm/gemini.ts` (e outros) só traduzem
   mensagens e tool calls. Custo: mais código, que precisa de testes.

Para a saída estruturada:

- **a) Modo JSON/schema de resposta do provedor.** Alguns provedores não combinam bem esse modo com tool calling.
- **b) Tool final `registrar_veredito` com schema zod.** Funciona igual em qualquer provedor com tool calling e encerra o loop de forma explícita.

## Decisão

Loop próprio (2) e veredito pela tool final (b). Provedor padrão: **Gemini API** com um modelo da linha Flash, pelo custo baixo e
pela camada gratuita para desenvolvimento. `LLM_PROVIDER` e `LLM_MODEL` escolhem o adaptador e o modelo; um segundo adaptador
(OpenAI ou Anthropic) é opcional e só entra se o primeiro der problema.
**Antes de aceitar:** confirmar na documentação atual do provedor o nome do modelo, os limites da camada gratuita e o preço por token
(tarefa T0.4), e anotar aqui.

## Consequências

- O loop pode ser testado com um LLM falso (determinístico), inclusive o limite de iterações.
- Trocar de provedor exige só um novo adaptador.
- O preço por token fica numa tabela em `backend/src/agent/llm/precos.ts`, usada para o custo estimado no log.

## Como é garantida

Teste `loop.test.ts` falha se `loop.ts` importar diretamente um SDK de provedor. Evals rodam no CI a cada PR.
