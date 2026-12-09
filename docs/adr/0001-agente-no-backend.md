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
- O site e a extensão precisam dizer claramente que a mensagem é enviada para análise (seção Privacidade).
- O custo mensal depende do número de análises (README, seção de custo).

## Privacidade

**Fato:** no site, a **mensagem inteira** colada pela pessoa (não só o link) é enviada à Gemini API como entrada do agente e fica
gravada no banco, na coluna `texto` da análise. Na camada gratuita da Gemini API, o Google pode usar o conteúdo enviado para
melhorar seus produtos ([Rate limits](https://ai.google.dev/gemini-api/docs/rate-limits#current-rate-limits), fonte já registrada
no ADR-0002). Uma mensagem de golpe pode trazer nome, telefone ou outros dados de quem a recebeu.

**Opções:** (a) camada paga, em que o conteúdo não é usado para melhorar produtos, com custo por análise desde o primeiro uso;
(b) camada gratuita com aviso explícito ao usuário.

**Decisão:**

- Manter a **camada gratuita** (b).
- **Aviso antes de analisar:** o site (tela I3) e a extensão (tela I6), ambos da Ingrid, mostram antes do envio que a mensagem
  é enviada ao Google (Gemini API), que pode usá-la para melhorar seus produtos, e recomendam apagar dados pessoais antes de colar.
- **Retenção de 30 dias para `texto`:** a coluna `texto` vira `null` 30 dias depois da criação da análise; o campo `veredito`
  (`classificacao`, `confianca`, `marca_imitada`, `motivos`, `recomendacao`, `sinais_de_manipulacao`), `url_analisada` e os tool calls
  ficam. O prazo vem da variável `RETENCAO_TEXTO_DIAS` (padrão `30`, no `.env.example`). Critério: API-11 em `specs/api.md`.

**Consequências:** o backend precisa de uma rotina de limpeza (S2) e de um teste que confira que análises mais antigas que
`RETENCAO_TEXTO_DIAS` ficam com `texto` nulo e mantêm o `veredito` (API-11). Se o produto passar a ter usuários reais em volume, a troca
para a camada paga é uma decisão nova (atualiza este ADR).

## Como é garantida

Job `verificar` do CI roda `npm run check:sem-segredos-no-front`.
