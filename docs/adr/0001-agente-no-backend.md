---
status: proposed
date: 2026-12-05
affects: [backend/**, web/**, extension/**, packages/analyzer/**]
enforced-by: script check:sem-segredos-no-front no CI (falha se web/ ou extension/ importarem SDK de LLM ou lerem *_API_KEY)
---

# ADR-0001 — Agente de IA no backend; extensão e site como clientes

## Contexto

O Link Guard começou como extensão que analisa os links da página com heurísticas locais (`analyzer.ts`, sem rede).
A rubrica do projeto final exige backend com API própria que chama o LLM, dados persistidos, agente com tools próprias,
evals no CI e produto no ar com URL pública. Prazo: 17/12. Uma extensão em modo desenvolvedor não tem URL pública.

## Opções

1. **Só extensão, IA no navegador.** Privacidade máxima e custo zero de servidor. Custo: não cumpre backend, agente com tools,
   evals no CI nem URL pública.
2. **Backend com agente; extensão e site como clientes.** O analyzer continua rodando localmente na extensão (rápido, sem rede)
   e também vira a tool `analisar_url` do agente. O site permite colar uma mensagem suspeita (WhatsApp/SMS) e é a URL pública.
   Custo: o link analisado vai ao servidor quando a pessoa pede "Analisar com IA"; há custo de LLM por análise.

## Decisão

Opção 2. O `analyzer` vira o pacote `packages/analyzer`, compartilhado pela extensão e pelo backend. A extensão continua funcionando
sem rede; só o botão "Analisar com IA" chama a API.

## Consequências

- A extensão ganha uma permissão de host, restrita à URL da API.
- O site e a extensão precisam dizer claramente que o link é enviado para análise.
- O custo mensal depende do número de análises (README, seção de custo).

## Como é garantida

Job `verificar` do CI roda `npm run check:sem-segredos-no-front`.
