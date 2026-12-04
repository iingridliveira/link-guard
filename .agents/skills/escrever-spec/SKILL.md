---
name: escrever-spec
description: Escreve ou atualiza uma spec em specs/ com critérios de aceite em EARS e IDs (AL-, AG-, HI-, MU- ou um prefixo novo), antes de qualquer código. Use quando uma feature nova não tiver spec, quando um critério estiver ambíguo, quando a etapa do backlog pedir "specs" ou quando alguém disser "especificar", "spec", "critério de aceite" ou "EARS".
---

<!-- Inspirado em "spec-driven-development" (Addy Osmani, MIT) e "tlc-spec-driven" (Felipe Rodrigues, CC-BY-4.0), via skills-pda. Ver CREDITOS.md. -->

# Escrever uma spec

Spec é o contrato entre quem pede e quem implementa. Código sem spec é chute. Aqui a spec é curta: uma tabela de critérios testáveis.

## Quando
- Feature nova ou mudança que toca mais de um arquivo e ainda não está em `specs/`.
- Critério que gera dúvida na implementação ou na revisão.
- Não use para correção de uma linha.

## Passos

1. **Pergunte antes de escrever.** Liste as decisões que são da pessoa (o que o usuário vê, o que acontece no erro, limites) e
   **pare até ter as respostas**. Suposição não substitui pergunta.
2. **Arquivo:** `specs/<NNN>-<nome>.md` (próximo número livre) ou a spec existente da feature. Cabeçalho com: quem usa, dono(s), fluxo central em uma linha.
3. **Critérios em EARS**, um por linha, com ID sequencial do prefixo da feature:

   | Padrão | Forma |
   |---|---|
   | Ubíquo | O sistema deve … |
   | Evento | Quando <evento>, o sistema deve … |
   | Estado | Enquanto <estado>, o sistema deve … |
   | Indesejado | Se <condição>, então o sistema deve … |
   | Opcional | Onde <recurso existir>, o sistema deve … |

4. **Cada critério precisa ser testável:** um resultado observável (status HTTP, texto na tela, valor salvo, tempo máximo). Evite "rápido", "amigável", "seguro" sem número ou exemplo.
5. **Cubra o lado ruim:** pelo menos um critério "Se … então" por fluxo (entrada inválida, serviço fora do ar, conteúdo malicioso).
6. **Contrato:** se a feature cruza site/extensão ↔ backend, atualize `specs/api.md` e avise que o PR precisa da aprovação dos dois.
7. **Índice:** adicione a linha em `specs/README.md`.
8. **Ligue aos testes:** diga, em `NOTAS` ou no PR, que cada teste deve começar com o ID (`it("AL-07: ...")`) e em qual pacote ele vai morar.

## Checklist antes de entregar
- [ ] Toda decisão de produto foi perguntada, não suposta.
- [ ] Todo critério tem ID único e resultado observável.
- [ ] Existe pelo menos um critério de erro/abuso por fluxo.
- [ ] `specs/README.md` e, se for o caso, `specs/api.md` atualizados.
