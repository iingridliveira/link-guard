# 004 — Mural de golpes (extra: checkpoint humano antes de ação irreversível)

Comunidade: quem tem a dor costuma avisar parentes e grupos. O mural é uma lista pública de golpes confirmados.
Publicar é **irreversível** para o usuário (outras pessoas veem), por isso exige confirmação humana.

| ID    | Critério (EARS)                                                                                                                                        |
| ----- | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| MU-01 | Quando o veredito for `dangerous` com confiança ≥ 0,8, o sistema deve oferecer "Publicar alerta no mural" com um texto de alerta proposto pelo agente. |
| MU-02 | O sistema não deve publicar nada no mural sem que o usuário revise o texto e clique em "Confirmar publicação".                                         |
| MU-03 | O texto publicado não deve conter dados pessoais: o backend remove telefones, e-mails e CPFs antes de salvar.                                          |
| MU-04 | Quando alguém abrir o mural, o sistema deve listar os alertas mais recentes com domínio (com o ponto trocado por `[.]`), marca imitada e data.         |
