---
status: proposed
date: 2026-12-06
affects: [backend/src/agent/**]
enforced-by: testes unitários do loop com LLM falso + evals no CI em PR que altera backend/src/agent/** e sob demanda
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

**SDK em vez de REST:** o adaptador usa `@google/genai` (SDK oficial) e não chamadas REST à mão, porque ele dá function calling
tipado, `usageMetadata` (tokens para o custo, AG-11) e `thoughtSignature` preservada entre turnos; o SDK fica isolado em
`llm/gemini.ts`, e o loop só conhece o `AdaptadorLLM` (AG-14).

**Modelo fixo:** `LLM_MODEL=gemini-3.8-flash`, em todos os ambientes (desenvolvimento, CI e produção). Aliases que mudam de destino
sozinhos, como `gemini-flash-latest`, são **proibidos**: os evals só comparam resultados entre execuções se o modelo for estável.
Trocar de modelo é uma decisão nova (atualiza este ADR e roda os evals de novo).

**Preço com duas faixas:** o preço pago do `gemini-3.8-flash` **dobra em 01/01/2027** (tabela abaixo). A tabela
`backend/src/agent/llm/precos.ts` precisa ter as duas faixas (até 31/12/2026 e a partir de 01/01/2027) e escolher a faixa pela data
da análise, para que o custo estimado no log continue correto depois da virada.

**Quando os evals rodam:** os evals usam LLM real, gastam tokens e exigem a `GEMINI_API_KEY` no CI, por isso **não rodam a cada PR**.
Rodam no CI só em PR que altera `backend/src/agent/**` (filtro de caminho) e manualmente (`npm run evals` ou disparo manual do
workflow), como diz o AGENTS.md. O ajuste do `ci.yml` para esse filtro fica para o S5.

## Dados do provedor (conferidos em 2026-12-06)

| Item                                                           | Valor conferido                                                                                                                                                                                                                                                                                                                    | Fonte                                                                                                                                                   |
| -------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Modelo Flash estável atual (`LLM_MODEL`)                       | `gemini-3.8-flash` (Gemini 3.8 Flash, estável; alternativa mais econômica: `gemini-3.5-flash-lite`, que substituiu o `gemini-2.5-flash` depreciado)                                                                                                                                                                                | [Gemini 3.8 Flash — Models](https://ai.google.dev/gemini-api/docs/models/gemini-3.8-flash)                                                              |
| Alias `gemini-flash-latest`                                    | Válido (categoria _Latest_, atualiza automaticamente para o lançamento mais recente da linha Flash, com aviso de 2 semanas por e-mail; pode apontar para preview/experimental). Último destino registrado no changelog (21/01/2026): `gemini-3-flash-preview`; destino atual exato após novos lançamentos: não confirmado          | [Model versions](https://ai.google.dev/gemini-api/docs/models#model-versions) · [Changelog](https://ai.google.dev/gemini-api/docs/changelog#01-21-2026) |
| Camada gratuita (RPM, TPM, RPD)                                | Free Tier disponível para `gemini-3.8-flash` e `gemini-3.5-flash-lite` (conteúdo usado para melhorar produtos Google; RPD reinicia à meia-noite PT). Valores numéricos fixos de RPM/TPM/RPD: não confirmado na documentação pública (variam por projeto/tier e são exibidos ao vivo no painel do Google AI Studio)                 | [Rate limits](https://ai.google.dev/gemini-api/docs/rate-limits#current-rate-limits)                                                                    |
| Preço pago — `gemini-3.8-flash` (por 1M tokens, Standard)      | Entrada: US$ 0,75 até 31/12/2026 (US$ 1,50 a partir de 01/01/2027). Saída (incl. _thinking_): US$ 3,75 até 31/12/2026 (US$ 7,50 a partir de 01/01/2027). Context caching: leitura US$ 0,075 até 31/12/2026 (US$ 0,15 a partir de 01/01/2027) e armazenamento US$ 0,50/1M tokens/h até 31/12/2026 (US$ 1,00 a partir de 01/01/2027) | [Pricing — Gemini 3.8 Flash](https://ai.google.dev/gemini-api/docs/pricing#gemini-3.8-flash)                                                            |
| Preço pago — `gemini-3.5-flash-lite` (por 1M tokens, Standard) | Entrada: US$ 0,30. Saída (incl. _thinking_): US$ 2,50. Context caching: leitura US$ 0,03 e armazenamento US$ 1,00/1M tokens/h                                                                                                                                                                                                      | [Pricing — Gemini 3.5 Flash-Lite](https://ai.google.dev/gemini-api/docs/pricing#gemini-3.5-flash-lite)                                                  |
| Function calling + saída estruturada                           | Suportado em **Preview** nos modelos Gemini 4 e Gemini 3 (incluindo `gemini-3.8-flash`), permitindo combinar `response_format` com Function Calling                                                                                                                                                                                | [Structured outputs with tools](https://ai.google.dev/gemini-api/docs/structured-output#tools)                                                          |

## Consequências

- O loop pode ser testado com um LLM falso (determinístico), inclusive o limite de iterações.
- Trocar de provedor exige só um novo adaptador.
- O preço por token fica numa tabela em `backend/src/agent/llm/precos.ts`, com as duas faixas de preço do `gemini-3.8-flash`
  (antes e depois de 01/01/2027), usada para o custo estimado no log.
- PR que não mexe no agente não consome tokens do LLM no CI.

## Segundo provedor: Anthropic (S5d)

**Por quê:** o Gemini tem cota e latência que variam; um segundo adaptador (`llm/anthropic.ts`, API de Messages) permite trocar de
provedor sem mexer no loop e usar um provedor compatível em outra URL.

**Como escolher:** `LLM_PROVIDER=anthropic` exige `ANTHROPIC_API_KEY`; `ANTHROPIC_BASE_URL` (opcional) aponta para um provedor
compatível. Sem `LLM_MODEL`, o padrão é `gemini-3.8-flash` (gemini) ou `claude-haiku-5-5` (anthropic); o modelo continua fixo, nunca
alias. O preço do modelo fora da tabela vem de `LLM_PRECO_ENTRADA_USD_1M` e `LLM_PRECO_SAIDA_USD_1M` (valem para qualquer modelo);
sem eles o custo é 0. Os evals aceitam os dois provedores. Só `llm/anthropic.ts` importa `@anthropic-ai/sdk` (AG-14).

## Como é garantida

Teste `loop.test.ts` falha se `loop.ts` importar diretamente um SDK de provedor. Evals rodam no CI em PR que altera
`backend/src/agent/**` (filtro de caminho, configurado no S5) e manualmente. O `.env.example` e a variável `LLM_MODEL` do CI usam
`gemini-3.8-flash`, nunca um alias.
