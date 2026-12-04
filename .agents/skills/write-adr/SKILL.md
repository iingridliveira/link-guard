---
name: write-adr
description: Escreve um Architecture Decision Record em docs/adr usando o template do projeto, incluindo como a decisão é garantida. Use quando uma mudança adiciona dependência de runtime, troca provedor ou modelo de LLM, muda a forma de deploy, muda uma fronteira entre frontend, backend e agente, ou quando um revisor pergunta por que algo foi feito assim.
---

<!-- Adaptado de "write-adr" (skills-pda, Iasmim Oliveira, MIT). Ver CREDITOS.md. -->

# Escrever um ADR

## Quando
- Nova dependência de runtime, novo serviço externo (banco, hospedagem, provedor de LLM).
- Escolha entre duas abordagens que uma pessoa razoável defenderia (ex.: loop próprio x framework de agentes).
- Reverter um ADR aceito: escreva um novo que o substitui; nunca edite o antigo.

Não é para: nomes, formatação ou qualquer coisa que o lint já decide.

## Como
1. Copie `docs/adr/0000-template.md` para o próximo número livre (veja o maior número em `docs/adr/`).
2. Preencha o frontmatter: `status: proposed`, data de hoje, `affects:` com os caminhos, `enforced-by:`.
3. Opções: pelo menos duas reais, cada uma com seu custo. "Não fazer nada" conta se for real.
4. **Como é garantida** é obrigatório: nome do teste, regra de lint, hook ou job de CI que quebra se alguém contrariar a decisão.
   Se nada garante, escreva `enforced-by: none` e uma frase explicando: é sinal de que a decisão vai se perder.
5. Adicione uma linha no índice `docs/adr/README.md`.

Agentes só propõem. Quem muda `status` para `accepted` é o Samuel.
