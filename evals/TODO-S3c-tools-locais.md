# TODO (S3c): casos de eval das tools locais

A pasta `evals/casos/` ainda não existe (o runner vem no S5). Quando existir, criar casos com fixture em `evals/fixtures/` que façam o agente usar:

- `analisar_url`: mensagem com link que imita banco (ex.: `itau-seguranca.xyz`) → o log de tool calls tem `analisar_url`.
- `buscar_marca`: mensagem que cita uma marca do catálogo → o log tem `buscar_marca` com os domínios oficiais.
- `registrar_veredito`: todo caso termina nela com veredito válido.
