# Contrato da API

Fronteira entre o site/extensão (Ingrid) e o backend (Samuel). Os dois lados trabalham contra este contrato;
mudanças aqui exigem aprovação dos dois no PR.

Base: `VITE_API_URL` (dev: `http://localhost:3333`). Requisições e respostas com corpo usam JSON
(`Content-Type: application/json`); rotas sem corpo de requisição não precisam enviá-lo, e `204` responde sem corpo.
Cabeçalho obrigatório: `X-Cliente-Id: <uuid gerado no navegador>` (HI-05).
Se o cabeçalho faltar ou não for um UUID, toda rota (menos `GET /api/saude`) responde `400 CLIENTE_ID_INVALIDO` (API-01).
Todo erro 4xx/5xx usa o corpo `Erro`; `503` é sempre `503 BANCO_INDISPONIVEL` ou `503 LLM_INDISPONIVEL` (API-02).
Se `GET` ou `DELETE /api/analises/:id` receber o id de uma análise criada com outro `X-Cliente-Id`, então a rota responde
`404 NAO_ENCONTRADA`, igual a um id inexistente, sem revelar que a análise existe (API-03; teste de rota em `backend/tests/`).

## Tipos

```ts
type Classificacao = "dangerous" | "suspicious" | "safe" | "inconclusive" | "refused";
// Os três primeiros são os mesmos vereditos do analyzer. Rótulos na tela:
// dangerous = "Golpe", suspicious = "Suspeito", safe = "Parece seguro",
// inconclusive = "Não deu para concluir", refused = "Pedido recusado".

interface Veredito {
  classificacao: Classificacao;
  confianca: number; // 0 a 1
  marca_imitada: string | null;
  motivos: string[]; // 1 a 5
  recomendacao: string;
  sinais_de_manipulacao: boolean;
}

interface ToolCall {
  ordem: number;
  tool: string;
  argumentos: unknown;
  resultado_resumo: string; // até 2 KB
  ok: boolean;
  latencia_ms: number;
}

interface Analise {
  id: string;
  criada_em: string; // ISO 8601
  texto: string;
  url_analisada: string;
  outras_urls: number;
  veredito: Veredito;
  tokens_entrada: number;
  tokens_saida: number;
  custo_usd: number;
  latencia_ms: number;
}

interface Erro {
  erro: { codigo: string; mensagem: string };
}
```

### Códigos de erro

| Status | `codigo`              | Quando                                                                                             |
| ------ | --------------------- | -------------------------------------------------------------------------------------------------- |
| `400`  | `CLIENTE_ID_INVALIDO` | `X-Cliente-Id` ausente ou que não é UUID (API-01)                                                  |
| `400`  | `CORPO_INVALIDO`      | JSON malformado, ou `texto` ausente, vazio ou que não é string                                     |
| `400`  | `SEM_LINK`            | `texto` válido (string de 1 a 5.000 caracteres) sem nenhuma URL (AL-07); nunca para corpo inválido |
| `400`  | `TEXTO_LONGO`         | `texto` com mais de 5.000 caracteres (AL-08)                                                       |
| `404`  | `NAO_ENCONTRADA`      | id inexistente ou de análise de outro cliente (API-03)                                             |
| `503`  | `BANCO_INDISPONIVEL`  | banco fora do ar (HI-04)                                                                           |
| `503`  | `LLM_INDISPONIVEL`    | provedor de LLM fora do ar (AG-15)                                                                 |
| `500`  | `ERRO_INTERNO`        | qualquer falha inesperada                                                                          |

## Rotas

| Método e caminho           | Corpo                                        | Sucesso                                                | Erros                                                                                                                                                         |
| -------------------------- | -------------------------------------------- | ------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `POST /api/analises`       | `{ "texto": string }` (1 a 5.000 caracteres) | `201` `Analise`                                        | `400 CORPO_INVALIDO`, `400 SEM_LINK` (AL-07), `400 TEXTO_LONGO` (AL-08), `503 BANCO_INDISPONIVEL` (HI-04), `503 LLM_INDISPONIVEL` (AG-15), `500 ERRO_INTERNO` |
| `GET /api/analises`        | —                                            | `200` `{ "itens": Analise[] }` (últimas 50 do cliente) | `503 BANCO_INDISPONIVEL`, `500 ERRO_INTERNO`                                                                                                                  |
| `GET /api/analises/:id`    | —                                            | `200` `Analise & { "tool_calls": ToolCall[] }`         | `404 NAO_ENCONTRADA` (também para análise de outro cliente, API-03), `503 BANCO_INDISPONIVEL`, `500 ERRO_INTERNO`                                             |
| `DELETE /api/analises/:id` | —                                            | `204`                                                  | `404 NAO_ENCONTRADA` (também para análise de outro cliente, API-03), `503 BANCO_INDISPONIVEL`, `500 ERRO_INTERNO`                                             |
| `GET /api/saude`           | —                                            | `200` `{ "ok": true }`                                 | —                                                                                                                                                             |

No `POST /api/analises`, a validação do corpo vem antes da busca de URL: corpo que não é JSON válido, ou `texto` ausente,
vazio ou que não é string, responde `400 CORPO_INVALIDO`. `400 SEM_LINK` vale só para `texto` válido sem nenhuma URL.

Extra (S7/I7): `POST /api/mural/propostas`, `POST /api/mural/publicacoes` (exige `{ "confirmado": true }`), `GET /api/mural`.

## API simulada (para o site antes do backend)

Com `VITE_API_SIMULADA=1`, o `web/` usa respostas fixas em `web/src/api/simulada.ts` com exatamente estes tipos.
Quando o S3 entrar na `main`, o I3/I4 desliga a simulação; o e2e (I5) roda contra o backend real com `LLM_PROVIDER=falso`.
