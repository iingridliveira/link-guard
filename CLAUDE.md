# CLAUDE.md

Instruções específicas para trabalhar neste projeto (Link Guard).

## Sobre o projeto

Extensão de navegador (Manifest V3) em TypeScript que detecta e sinaliza links falsos/suspeitos em qualquer página. A lógica de detecção fica em `src/analyzer.ts` e é pura (sem `chrome.*`, sem DOM), para permanecer testável em Node puro.

## Regras de arquitetura

- **Nunca** misture lógica de detecção de heurísticas com código que depende do DOM ou de APIs do `chrome.*`. Toda heurística nova entra em `src/analyzer.ts` como função pura, testável isoladamente.
- `src/content.ts`, `src/background.ts` e `src/popup/` apenas consomem `analyzer.ts` — não duplicam heurísticas.
- Novas heurísticas de detecção devem: (1) receber pontuação (`score`) proporcional à gravidade, (2) adicionar uma razão legível em português em `reasons`, (3) ter pelo menos um teste em `tests/analyzer.test.ts` cobrindo o caso positivo e, quando fizer sentido, o caso negativo (não deve marcar domínios legítimos como falso positivo).
- Testes ficam em `tests/`, nunca junto do código-fonte em `src/`.

## Comandos

- `npm test` — roda a suíte de testes (Vitest). Rode sempre após alterar `src/analyzer.ts`.
- `npm run typecheck` — checagem de tipos TypeScript sem emitir arquivos.
- `npm run build` — type-checa e empacota a extensão em `dist/` (usa esbuild).

## Convenções

- Strings visíveis ao usuário (motivos de suspeita, textos do popup) são em português.
- Não introduza dependências pesadas; o projeto é intencionalmente enxuto (TypeScript + Vitest + esbuild).
- Ao adicionar uma marca à lista `KNOWN_BRANDS` ou um TLD a `SUSPICIOUS_TLDS`, adicione o teste correspondente.
