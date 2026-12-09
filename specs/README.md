# Specs

Critérios de aceite no formato **EARS** (Easy Approach to Requirements Syntax).
Cada critério tem um ID (`AL-01`, `AG-03`…). Todo teste unitário, e2e ou eval que valida um critério cita o ID no nome
(ex.: `it("AL-02: domínio homógrafo vira dangerous", ...)`). O template de PR pede os IDs implementados.

| Arquivo                                                  | Feature                                                           | Prioridade        |
| -------------------------------------------------------- | ----------------------------------------------------------------- | ----------------- |
| [001-analise-de-mensagem.md](001-analise-de-mensagem.md) | Colar mensagem ou link e receber veredito                         | Central           |
| [002-agente.md](002-agente.md)                           | Loop do agente, tools, saída estruturada, segurança (chega na S1) | Central           |
| [003-historico.md](003-historico.md)                     | Histórico persistido e log de cada execução                       | Central           |
| [004-mural.md](004-mural.md)                             | Publicar alerta no mural com confirmação humana                   | Extra (majestoso) |
| [api.md](api.md)                                         | Contrato entre site/extensão e backend (chega na S1)              | Central           |

## Padrões EARS usados

| Padrão     | Forma                                    |
| ---------- | ---------------------------------------- |
| Ubíquo     | O sistema deve …                         |
| Evento     | Quando <evento>, o sistema deve …        |
| Estado     | Enquanto <estado>, o sistema deve …      |
| Indesejado | Se <condição>, então o sistema deve …    |
| Opcional   | Onde <recurso existir>, o sistema deve … |
