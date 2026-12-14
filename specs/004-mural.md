# 004 — Mural de golpes (extra: checkpoint humano antes de ação irreversível)

Comunidade: quem tem a dor costuma avisar parentes e grupos. O mural é uma lista pública de golpes confirmados.
Publicar é **irreversível** para o usuário (outras pessoas veem), por isso exige confirmação humana.

| ID    | Critério (EARS)                                                                                                                                                                                                                                                                                    |
| ----- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| MU-01 | Quando o veredito for `dangerous` com confiança ≥ 0,8 e sem sinais de manipulação (`sinais_de_manipulacao: false`), o sistema deve oferecer "Publicar alerta no mural" para domínios elegíveis, com prévia gerada pelo backend a partir de um aviso fixo, sem texto livre do agente ou do usuário. |
| MU-02 | O sistema não deve publicar nada no mural sem que o usuário revise o texto e clique em "Confirmar publicação".                                                                                                                                                                                     |
| MU-03 | O alerta público não deve conter dados pessoais: o backend não publica texto livre, valida o domínio, restringe a marca ao catálogo e rejeita conteúdo suspeito de conter telefone, e-mail ou CPF antes de salvar.                                                                                 |
| MU-04 | Quando alguém abrir o mural, o sistema deve listar os alertas mais recentes com domínio (com o ponto trocado por `[.]`), marca imitada e data.                                                                                                                                                     |
