# 001 — Análise de mensagem suspeita

**Quem usa:** pessoa que recebeu um link por WhatsApp, SMS ou e-mail e não sabe se é golpe.
**Donos:** site e regras — Ingrid; backend — Samuel. Contrato em [`api.md`](api.md).
**Fluxo central:** colar a mensagem (ou só o link) → ver o veredito explicado → saber o que fazer.

## Critério do texto visível na extensão

- **FP-01:** Quando o texto visível de um link exibir um endereço com sufixo ICANN reconhecido, o analyzer deve sinalizar divergência se o destino não corresponder ao domínio exibido. Dentro de uma frase, somente endereços com `http://`, `https://` ou `www.` e domínios oficiais do catálogo contam. Pontuação ao redor do endereço não impede a comparação, e um candidato compatível não elimina a verificação dos demais.
- **FP-01 (controle negativo):** Se o texto contiver apenas nomes de tecnologias com sufixo inexistente, nomes de arquivo convencionais como `README.md` ou nomes isolados terminados em `.py` ou `.sh` sem indicação explícita de URL, então o analyzer não deve sinalizar divergência por esse texto. As demais regras continuam valendo.

## Critérios de aceite

| ID    | Critério (EARS)                                                                                                                                                                                                                                                                                   |
| ----- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| AL-01 | Quando o usuário enviar um texto com pelo menos uma URL http(s), o sistema deve extrair as URLs e analisar a primeira, informando quantas outras foram encontradas.                                                                                                                               |
| AL-02 | Quando a URL usar caracteres de outro alfabeto (homógrafo) que imitam o domínio de uma marca do catálogo, o sistema deve classificar como `dangerous` e nomear a marca imitada.                                                                                                                   |
| AL-03 | Quando a URL pertencer a um domínio oficial do catálogo (`data/brands.json`), o sistema deve classificar como `safe`.                                                                                                                                                                             |
| AL-04 | Quando a URL combinar o nome de uma marca com palavras-isca (ex.: `seguro`, `pix`, `atualizacao`) em domínio que não é da marca, o sistema deve classificar como `dangerous` ou `suspicious`.                                                                                                     |
| AL-05 | O sistema deve exibir o veredito com: classificação, nível de confiança, marca imitada (se houver), até 5 motivos em linguagem simples e uma recomendação de ação.                                                                                                                                |
| AL-06 | Enquanto a análise estiver em andamento, o sistema deve mostrar o estado de carregamento e as etapas já concluídas.                                                                                                                                                                               |
| AL-07 | Se o texto enviado não contiver URL http(s), então o backend deve responder `400 SEM_LINK` com a mensagem "Não encontrei nenhum link para analisar." e não chamar o LLM.                                                                                                                          |
| AL-08 | Se o texto tiver mais de 5.000 caracteres, então o backend deve responder `400 TEXTO_LONGO` sem chamar o LLM.                                                                                                                                                                                     |
| AL-09 | Se a URL apontar para `localhost`, IP privado, IP de link-local ou porta diferente de 80/443, então o sistema deve recusar a análise de página sem acessá-la e explicar o motivo. A checagem vale para o IP obtido ao resolver o DNS, e a conexão deve usar esse mesmo IP (contra DNS rebinding). |
| AL-10 | Se a análise falhar, então o frontend deve mostrar `erro.mensagem` sem perder o texto digitado e, só nos códigos em que a API-08 permite nova tentativa, a opção "Tentar de novo".                                                                                                                |
| AL-11 | O sistema deve concluir 95% das análises em até 15 segundos, abaixo do corte de 20 s da API-06, medido pela latência registrada no runner dos evals (`npm run evals`).                                                                                                                            |
