# Contrato da API

Fronteira entre o site/extensão (Ingrid) e o backend (Samuel). Os dois lados trabalham contra este contrato;
mudanças aqui exigem aprovação dos dois no PR.

Base: `VITE_API_URL` (dev: `http://localhost:3333`). Requisições e respostas com corpo usam JSON
(`Content-Type: application/json`); rotas sem corpo de requisição não precisam enviá-lo, e `204` responde sem corpo.
Cabeçalho obrigatório: `X-Cliente-Id: <uuid gerado no navegador>` (HI-05), com as exceções de API-04.

## Critérios de aceite

API-04 a API-11 são decisões do Samuel em resposta à revisão do PR #2 (Ingrid e bot).

| ID     | Critério (EARS)                                                                                                                                                                                                                                                                                                                                                              | Como é verificado                                                                                                                                                                                                                                                                                      | Etapa dona      |
| ------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | --------------- |
| API-01 | Se o cabeçalho `X-Cliente-Id` faltar ou não for um UUID, então toda rota (menos as isentas em API-04) deve responder `400 CLIENTE_ID_INVALIDO`.                                                                                                                                                                                                                              | Teste de rota em `backend/tests/`: sem cabeçalho e com valor que não é UUID, em cada rota de `/api/analises`                                                                                                                                                                                           | S2              |
| API-02 | O backend deve responder todo erro 4xx/5xx com o corpo `Erro` e um `codigo` da tabela de códigos; `503` deve ser sempre `503 BANCO_INDISPONIVEL` ou `503 LLM_INDISPONIVEL`.                                                                                                                                                                                                  | Teste de rota em `backend/tests/` validando o corpo de cada erro com o schema zod de `Erro`                                                                                                                                                                                                            | S2              |
| API-03 | Se `GET` ou `DELETE /api/analises/:id` receber o id de uma análise criada com outro `X-Cliente-Id`, então a rota deve responder `404 NAO_ENCONTRADA`, igual a um id inexistente, sem revelar que a análise existe.                                                                                                                                                           | Teste de rota em `backend/tests/` com dois clientes                                                                                                                                                                                                                                                    | S2              |
| API-04 | Quando receber `OPTIONS` (preflight CORS), `GET /api/saude` ou uma rota inexistente, o backend deve responder sem exigir `X-Cliente-Id`: preflight com os cabeçalhos CORS, saúde com `200`, rota inexistente com `404 NAO_ENCONTRADA`.                                                                                                                                       | Teste de rota em `backend/tests/`: `OPTIONS /api/analises` sem o cabeçalho não recebe `400`; rota inexistente sem o cabeçalho recebe `404 NAO_ENCONTRADA`                                                                                                                                              | S2              |
| API-05 | Quando a extensão pedir análise de um link, ela deve enviar a URL como `texto` em `POST /api/analises` (não há rota nem campo próprio); em qualquer origem, `url_analisada` deve ser a primeira URL encontrada no `texto` e `outras_urls` a contagem das demais.                                                                                                             | Teste de rota em `backend/tests/` com texto de várias URLs (S2); teste do cliente da extensão conferindo o corpo enviado (I6)                                                                                                                                                                          | S2 (rota) e I6  |
| API-06 | Se o `POST /api/analises` passar de 20 s, então o backend deve encerrar a análise sem gravar nada e responder `503 LLM_INDISPONIVEL` (coerente com AG-15).                                                                                                                                                                                                                   | Teste unitário do loop com LLM falso lento e relógio simulado: nenhuma análise gravada; teste de rota conferindo `503 LLM_INDISPONIVEL`                                                                                                                                                                | S3              |
| API-07 | Se um mesmo `X-Cliente-Id` pedir mais de 10 análises (`POST /api/analises`) em um minuto, então o backend deve responder `429 LIMITE_EXCEDIDO` com o cabeçalho `Retry-After` (em segundos).                                                                                                                                                                                  | Teste de rota em `backend/tests/`: 11º pedido no mesmo minuto recebe `429` com `Retry-After`; outro cliente não é afetado                                                                                                                                                                              | S2              |
| API-08 | O backend deve escrever `erro.mensagem` em português do Brasil, pronta para ser exibida ao usuário. Os clientes devem oferecer nova tentativa só para `503 BANCO_INDISPONIVEL`, `503 LLM_INDISPONIVEL`, `429 LIMITE_EXCEDIDO` (respeitando `Retry-After`) e para falha de rede em que a API nem respondeu (código `SEM_CONEXAO`, gerado só no cliente); os demais `4xx` não. | Teste de rota conferindo a mensagem de cada código (S2); testes de componente do site e da extensão: botão "Tentar de novo" só nesses códigos (I3, I4, I6)                                                                                                                                             | S2, I3, I4 e I6 |
| API-09 | O site e a extensão devem exibir `resultado_resumo` e todo texto vindo do agente (`motivos`, `recomendacao`, `marca_imitada`) como texto, nunca como HTML.                                                                                                                                                                                                                   | Teste de componente com conteúdo `<img src=x onerror=...>` renderizado como texto literal; sem `dangerouslySetInnerHTML` nem `innerHTML` nesses campos                                                                                                                                                 | I3, I4 e I6     |
| API-10 | Se um mesmo IP pedir mais de `LIMITE_POR_IP_MIN` análises (`POST /api/analises`, padrão 20) em um minuto, qualquer que seja o `X-Cliente-Id`, ou se o total de análises do dia passar de `TETO_DIARIO` (padrão 1000, todos os clientes), então o backend deve responder `429 LIMITE_EXCEDIDO` com `Retry-After` (em segundos) sem chamar o LLM.                              | Teste de rota em `backend/tests/` com env reduzida: pedidos do mesmo IP com um `X-Cliente-Id` novo a cada vez recebem `429` com `Retry-After` após o limite; com o teto diário atingido, outro IP recebe `429`; o LLM falso não é chamado                                                              | S2              |
| API-11 | Quando uma análise tiver mais de `RETENCAO_TEXTO_DIAS` dias (padrão 30), o backend deve gravar `texto = null` nela, mantendo `url_analisada`, `outras_urls`, `veredito` e os tool calls; as rotas devem devolver `texto: null` para essas análises (ADR-0001).                                                                                                               | Teste em `backend/tests/` da rotina de limpeza (job que roda `UPDATE analises SET texto = NULL WHERE criada_em < now() - RETENCAO_TEXTO_DIAS`): com relógio simulado, análise antiga fica com `texto` nulo e `veredito` igual; análise recente não muda; `GET /api/analises/:id` devolve `texto: null` | S2              |

## Limitações aceitas

- `X-Cliente-Id` não é autenticação: quem tiver o UUID lê e apaga as análises daquele cliente. É um risco aceito para o projeto.
- O site e a extensão geram ids diferentes, então uma análise feita em um não aparece no histórico do outro.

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
  texto: string | null; // null depois de apagado pela retenção (API-11)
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
| `404`  | `NAO_ENCONTRADA`      | id inexistente, análise de outro cliente (API-03) ou rota inexistente (API-04)                     |
| `429`  | `LIMITE_EXCEDIDO`     | limite por `X-Cliente-Id` (API-07), por IP ou teto diário (API-10); vem com `Retry-After`          |
| `503`  | `BANCO_INDISPONIVEL`  | banco fora do ar (HI-04)                                                                           |
| `503`  | `LLM_INDISPONIVEL`    | provedor de LLM fora do ar (AG-15) ou análise acima de 20 s (API-06)                               |
| `500`  | `ERRO_INTERNO`        | qualquer falha inesperada                                                                          |

## Rotas

| Método e caminho           | Corpo                                        | Sucesso                                                | Erros                                                                                                                                                                                                 |
| -------------------------- | -------------------------------------------- | ------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `POST /api/analises`       | `{ "texto": string }` (1 a 5.000 caracteres) | `201` `Analise`                                        | `400 CORPO_INVALIDO`, `400 SEM_LINK` (AL-07), `400 TEXTO_LONGO` (AL-08), `429 LIMITE_EXCEDIDO` (API-07, API-10), `503 BANCO_INDISPONIVEL` (HI-04), `503 LLM_INDISPONIVEL` (AG-15), `500 ERRO_INTERNO` |
| `GET /api/analises`        | —                                            | `200` `{ "itens": Analise[] }` (últimas 50 do cliente) | `503 BANCO_INDISPONIVEL`, `500 ERRO_INTERNO`                                                                                                                                                          |
| `GET /api/analises/:id`    | —                                            | `200` `Analise & { "tool_calls": ToolCall[] }`         | `404 NAO_ENCONTRADA` (também para análise de outro cliente, API-03), `503 BANCO_INDISPONIVEL`, `500 ERRO_INTERNO`                                                                                     |
| `DELETE /api/analises/:id` | —                                            | `204`                                                  | `404 NAO_ENCONTRADA` (também para análise de outro cliente, API-03), `503 BANCO_INDISPONIVEL`, `500 ERRO_INTERNO`                                                                                     |
| `GET /api/saude`           | —                                            | `200` `{ "ok": true }`                                 | —                                                                                                                                                                                                     |

No `POST /api/analises`, a validação do corpo vem antes da busca de URL: corpo que não é JSON válido, ou `texto` ausente,
vazio ou que não é string, responde `400 CORPO_INVALIDO`. `400 SEM_LINK` vale só para `texto` válido sem nenhuma URL.

Extra (S7/I7): `POST /api/mural/propostas`, `POST /api/mural/publicacoes` (exige `{ "confirmado": true }`), `GET /api/mural`.

## API simulada (para o site antes do backend)

Com `VITE_API_SIMULADA=1`, o `web/` usa respostas fixas em `web/src/api/simulada.ts` com exatamente estes tipos.
A simulação reproduz também os erros `400`, `404`, `429 LIMITE_EXCEDIDO` (com `Retry-After`), `503 BANCO_INDISPONIVEL` e
`503 LLM_INDISPONIVEL`, para o site testar os estados de erro e de nova tentativa antes do backend.
Quando o S3 entrar na `main`, o I3/I4 desliga a simulação; o e2e (I5) roda contra o backend real com `LLM_PROVIDER=falso`.
