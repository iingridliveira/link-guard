# Link Guard

Todo dia, ataques de phishing escondem seu verdadeiro destino atrás de links que parecem confiáveis, e a maioria das pessoas não tem como perceber isso antes de clicar — o Link Guard é uma extensão de navegador que analisa cada link de uma página e sinaliza, visualmente, os que parecem falsos ou suspeitos.

## O que ela faz

- Escaneia todos os links (`<a href="...">`) da página atual.
- Aplica heurísticas de segurança para calcular um score de suspeita e um veredito (`safe`, `suspicious`, `dangerous`), entre elas:
  - endereços IP no lugar de domínio;
  - domínios em punycode ou com mistura de alfabetos (ataques de homoglifos);
  - encurtadores de link conhecidos;
  - o truque clássico de `@` na URL (`https://banco-real.com@site-malicioso.com`);
  - excesso de subdomínios;
  - typosquatting e personificação de marcas conhecidas (ex.: `paypa1.com`, `paypal-seguro.com`);
  - divergência entre o texto exibido do link e o destino real.
- Destaca visualmente (borda + tooltip) os links suspeitos ou perigosos diretamente na página.
- Mostra um resumo no popup da extensão e no badge do ícone da barra de ferramentas.

## Estrutura do projeto

```
src/            código-fonte da extensão (TypeScript)
  analyzer.ts   heurísticas de detecção (lógica pura, sem dependência de navegador)
  content.ts    content script: escaneia a página e sinaliza links
  background.ts service worker: mantém o badge do ícone atualizado
  popup/        popup da extensão
tests/          testes automatizados (Vitest), separados do código-fonte
manifest.json   manifesto da extensão (Manifest V3)
scripts/        script de build (empacota os arquivos para dist/)
```

## Desenvolvimento

Instalar dependências:

```bash
npm install
```

Rodar os testes:

```bash
npm test
```

Checar tipos:

```bash
npm run typecheck
```

Gerar o build da extensão (saída em `dist/`):

```bash
npm run build
```

## Instalar no navegador (modo desenvolvedor)

1. Rode `npm run build`.
2. Abra `chrome://extensions` (ou equivalente no seu navegador baseado em Chromium).
3. Ative o "Modo do desenvolvedor".
4. Clique em "Carregar sem compactação" e selecione a pasta `dist/`.
