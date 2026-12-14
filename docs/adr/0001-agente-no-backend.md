---
status: proposed
date: 2026-12-05
affects: [backend/**, web/**, extension/**, packages/analyzer/**]
enforced-by: script check:sem-segredos-no-front no CI (falha se web/ ou extension/ importarem SDK de LLM ou lerem *_API_KEY); testes do aviso em extension/tests/analise-ia.test.ts e web/tests/tela-analise.test.tsx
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

**Fato:** no site, a **mensagem inteira** colada pela pessoa (não só o link) é enviada ao provedor de LLM configurado no backend
(`LLM_PROVIDER`, ADR-0002) como entrada do agente. Na extensão, vai o link inteiro. Esse conteúdo fica gravado no banco, na coluna
`texto` da análise. O provedor muda por variável de ambiente, e cada provedor (e cada plano) tem a própria regra de guarda e de
uso do conteúdo, que nem sempre está confirmada. Uma mensagem de golpe pode trazer nome, telefone ou outros dados de quem a recebeu.
Além do LLM, o domínio do link vai a serviços públicos de consulta (RDAP, Certificate Transparency) e o backend pode abrir a página.

**Opções:** (a) só usar provedor e plano com regra confirmada de não uso do conteúdo, e citar essa regra no aviso; (b) aviso
explícito que não nomeia o provedor, com uma página de privacidade que diz qual é o provedor atual e o que está ou não confirmado.

**Decisão:**

- **Aviso neutro quanto ao provedor** (b). O aviso não afirma nada sobre o que o provedor faz com o conteúdo enquanto isso não
  estiver confirmado.
- **Aviso antes de analisar:** o site (tela I3) e a extensão (tela I6), ambos da Ingrid, mostram um aviso antes do envio.
  - **Comum aos dois:** o conteúdo vai ao servidor do Link Guard e a um serviço de IA externo; a pessoa é orientada a não enviar
    dados pessoais; ao lado do aviso, um link visível leva a [`docs/PRIVACIDADE.md`](../PRIVACIDADE.md).
  - **Site:** o próprio aviso diz que o texto é apagado em 30 dias e que o link e o resultado ficam guardados.
  - **Extensão:** o aviso diz que o link e o resultado ficam guardados e deixa o prazo do `texto` para a página de privacidade.
    Como na extensão o `texto` é o próprio link, o aviso não fala em 30 dias, para não prometer que o link é apagado nesse prazo.
- **Página de privacidade:** `docs/PRIVACIDADE.md` nomeia o provedor e a hospedagem do deploy atual, lista os serviços que recebem
  o domínio e diz o que fica guardado e por quanto tempo. Ela é atualizada no mesmo PR que trocar `LLM_PROVIDER` ou o provedor
  de produção, sem recompilar a extensão nem republicar o site.
- **Retenção de 30 dias para `texto`:** a coluna `texto` vira `null` 30 dias depois da criação da análise; o campo `veredito`
  (`classificacao`, `confianca`, `marca_imitada`, `motivos`, `recomendacao`, `sinais_de_manipulacao`), `url_analisada` e os tool calls
  ficam. O prazo vem da variável `RETENCAO_TEXTO_DIAS` (padrão `30`, no `.env.example`). Critério: API-11 em `specs/api.md`.

**Consequências:** o backend precisa de uma rotina de limpeza (S2) e de um teste que confira que análises mais antigas que
`RETENCAO_TEXTO_DIAS` ficam com `texto` nulo e mantêm o `veredito` (API-11). Trocar de provedor (ou de plano) exige atualizar
`docs/PRIVACIDADE.md`. Mudar `RETENCAO_TEXTO_DIAS` em produção exige atualizar, no mesmo PR, o aviso do site e
`docs/PRIVACIDADE.md`, que citam 30 dias. Se a regra de uso do conteúdo de um provedor for confirmada, o aviso pode citá-la; se o produto passar a ter
usuários reais em volume, exigir um plano sem uso do conteúdo (a) é uma decisão nova (atualiza este ADR).

## Como é garantida

Job `verificar` do CI roda `npm run check:sem-segredos-no-front`.

Aviso antes de analisar: `extension/tests/analise-ia.test.ts` (PR #33) e `web/tests/tela-analise.test.tsx` (PR #34) conferem que o
aviso aparece antes do envio, não promete prazo para o link e tem o link para `docs/PRIVACIDADE.md`. Nenhum teste garante que a
página continua certa depois de uma troca de provedor: isso depende da revisão do PR que trocar o provedor.
