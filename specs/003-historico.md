# 003 — Histórico e log de execução

**Donos:** telas — Ingrid; persistência e rotas — Samuel. Contrato em [`api.md`](api.md).

| ID    | Critério (EARS)                                                                                                                                                                                            |
| ----- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| HI-01 | Quando uma análise terminar, o sistema deve persistir no banco: texto enviado, URL analisada, veredito, data, tokens, custo e latência.                                                                    |
| HI-02 | Quando o usuário abrir o histórico, o sistema deve listar as últimas 50 análises do seu identificador anônimo de navegador, da mais recente para a mais antiga.                                            |
| HI-03 | Quando o usuário abrir uma análise do histórico, o sistema deve mostrar o veredito e a linha do tempo das tool calls (tool, argumentos, resultado resumido, latência).                                     |
| HI-04 | Se o banco estiver indisponível, então o backend deve responder 503 com mensagem clara, e o frontend deve mostrar o erro sem quebrar a página.                                                             |
| HI-05 | O sistema não deve exigir cadastro: o identificador anônimo é gerado no navegador e enviado no cabeçalho `X-Cliente-Id`.                                                                                   |
| HI-06 | Quando o usuário pedir para apagar uma análise criada com o seu `X-Cliente-Id`, o sistema deve removê-la junto com suas tool calls; análise de outro cliente responde `404`, igual a inexistente (API-03). |
