# Privacidade no Link Guard

Esta página explica o que acontece quando você pede uma análise ao Link Guard. Ela vale para o site e para o botão
**"Analisar com IA"** da extensão. Nós a atualizamos aqui, sem precisar publicar uma nova versão da extensão.

## O que fica só no seu navegador

A extensão confere os links de cada página **no próprio navegador**, com regras locais. Nada é enviado enquanto você
só navega. O envio acontece apenas quando você clica em **"Analisar com IA"** (extensão) ou em **"Analisar"** (site).

## O que é enviado e para quem

- **Extensão:** o link inteiro em que você clicou em "Analisar com IA", inclusive o que vem depois do `?`.
- **Site:** a mensagem inteira que você colou.

Isso vai para:

1. **O servidor do Link Guard**, hospedado no Render (região de Oregon, EUA), com banco de dados Postgres no Neon.
2. **Um serviço de IA externo**, que lê o conteúdo e ajuda a decidir o veredito. No deploy atual, o provedor é a
   **Cosmos Pro**, que oferece o modelo `claude-haiku-5-5`. Ainda não confirmamos o que a Cosmos Pro faz com o
   conteúdo recebido (por exemplo, se guarda ou usa para treinamento), por isso não afirmamos nada sobre isso aqui.
3. **Serviços públicos de consulta**, só com o domínio do link: o registro do domínio (RDAP, como `rdap.registro.br`
   e `rdap.org`) e os certificados emitidos para ele (`crt.sh`).
4. **O próprio endereço do link**: o servidor do Link Guard pode abrir a página para ler o conteúdo. Quem mantém
   aquela página pode ver que ela foi acessada.

## O que o Link Guard guarda e por quanto tempo

- **O texto enviado** (a mensagem do site ou o link da extensão): apagado automaticamente **30 dias** depois da análise.
- **O link analisado, o resultado** (veredito, motivos, recomendação) **e o registro das verificações** feitas pelo
  agente: ficam guardados, sem prazo de exclusão automática.
- Cada navegador recebe um identificador aleatório. Ele não tem seu nome nem seu e-mail e só serve para mostrar o seu
  histórico. O site e a extensão usam identificadores diferentes.

No site, você pode apagar uma análise do seu histórico. A extensão ainda não tem histórico nem botão de apagar.

## Recomendações

- Apague dados pessoais (nome, CPF, telefone, códigos de acesso) antes de colar uma mensagem.
- Não peça análise de links que contenham dados pessoais ou códigos de acesso.

## Mudanças

Se o provedor de IA, a hospedagem ou o prazo de guarda mudarem, esta página muda junto. Histórico de alterações:
[commits deste arquivo](https://github.com/iingridliveira/link-guard/commits/main/docs/PRIVACIDADE.md).
