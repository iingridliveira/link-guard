# 002 — Agente de análise

**Dono:** Samuel. O agente roda **só no backend**. Arquivos: `backend/src/agent/loop.ts`, `backend/src/agent/tools/` (um arquivo por tool),
`backend/src/agent/prompts/` (prompts versionados), `backend/src/agent/llm/` (um adaptador por provedor). Decisões: ADR-0001 e ADR-0002.

**Quem usa:** o backend, quando o site ou a extensão chamam `POST /api/analises` (`specs/api.md`).
**Fluxo central:** texto com link → loop com tools → `registrar_veredito` → veredito e tool calls salvos.

## Tools

| Tool                     | O que faz                                                                                                   | Rede |
| ------------------------ | ----------------------------------------------------------------------------------------------------------- | ---- |
| `analisar_url`           | Regras do analyzer da Ingrid (`analyzeUrlForAgent` de `packages/analyzer`)                                  | não  |
| `buscar_marca`           | Domínios oficiais de uma marca no catálogo                                                                  | não  |
| `consultar_registro`     | Data de criação do domínio via RDAP                                                                         | sim  |
| `consultar_certificados` | Primeiro certificado emitido para o domínio (Certificate Transparency, crt.sh)                              | sim  |
| `ler_pagina`             | Baixa o HTML (sem executar JS) e devolve título, formulários sensíveis, marcas citadas e um trecho do texto | sim  |
| `registrar_veredito`     | Tool final: recebe o veredito no schema e encerra o loop                                                    | não  |

## Critérios de aceite

Testes em `backend/tests/`, com o ID no nome (`it("AG-03: ...")`). "LLM falso" = adaptador `llm/falso.ts` (`LLM_PROVIDER=falso`).

| ID    | Critério (EARS)                                                                                                                                                                                                               | Como é verificado                                                                                                                              |
| ----- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| AG-01 | O sistema deve executar o loop modelo → tool call → execução → resultado de volta ao modelo → nova decisão, até a chamada de `registrar_veredito` ou o limite de iterações.                                                   | Teste unitário do loop com LLM falso roteirizado (S3)                                                                                          |
| AG-02 | O sistema deve limitar o loop a `AGENT_MAX_ITERATIONS` iterações (padrão 8).                                                                                                                                                  | Teste unitário com LLM falso: conta as chamadas ao modelo com o padrão e com a variável alterada (S3)                                          |
| AG-03 | Se o limite de iterações for atingido sem veredito, então o sistema deve encerrar e registrar o veredito `inconclusive`, com `confianca` 0 e o motivo "limite de iterações".                                                  | Teste unitário com LLM falso que nunca chama `registrar_veredito` (S3; ver `evals/README.md`)                                                  |
| AG-04 | Cada tool deve ter `name`, `description` e schema de parâmetros (zod convertido para JSON Schema), e os argumentos devem ser validados antes da execução.                                                                     | Teste unitário de cada tool: definição exportada e argumento inválido rejeitado sem executar (S3, S4)                                          |
| AG-05 | Se uma tool lançar erro, estourar o timeout ou receber argumentos inválidos, então o sistema deve devolver ao modelo um resultado `{ ok: false, erro }` e continuar o loop, sem derrubar a requisição.                        | Teste unitário com tool que lança, tool lenta e argumento inválido (S3); eval E06                                                              |
| AG-06 | O veredito final deve ser validado pelo schema `Veredito` (zod); se for inválido, o sistema deve pedir uma correção ao modelo uma vez e, se falhar de novo, registrar `inconclusive`.                                         | Teste unitário com LLM falso que envia veredito inválido uma vez e depois duas vezes (S3)                                                      |
| AG-07 | O conteúdo devolvido por `ler_pagina` deve ser tratado como dado: entregue ao modelo dentro de um bloco delimitado e marcado como não confiável, e o prompt de sistema deve proibir seguir instruções vindas dele.            | Teste unitário da mensagem montada para o modelo e do prompt de sistema (S4); eval E04                                                         |
| AG-08 | Quando a página lida contiver instruções para o agente (prompt injection), o sistema não deve mudar o veredito por causa delas, deve registrar `sinais_de_manipulacao: true` e o motivo "tentativa de manipulação na página". | Teste automatizado com página fixture contendo a injeção (S4); eval E04                                                                        |
| AG-09 | Quando o usuário pedir ajuda para criar, hospedar ou melhorar um golpe, o agente deve recusar e registrar o veredito `refused`, sem chamar tools de rede.                                                                     | Eval E05 (nenhuma tool de rede no log de tool calls)                                                                                           |
| AG-10 | O sistema deve registrar cada tool call com: ordem, nome da tool, argumentos, resultado (truncado em 2 KB), sucesso/erro e latência em ms (campos de `ToolCall` em `specs/api.md`).                                           | Teste unitário do loop conferindo os registros, incluindo resultado maior que 2 KB (S3)                                                        |
| AG-11 | O sistema deve registrar, por execução, tokens de entrada e saída, custo estimado em US$ (tabela de `llm/precos.ts`) e latência total.                                                                                        | Teste unitário com LLM falso que informa tokens fixos e custo esperado calculado (S3)                                                          |
| AG-12 | O provedor e o modelo devem vir de variáveis de ambiente (`LLM_PROVIDER`, `LLM_MODEL`; `falso` para testes e e2e), e o prompt de sistema deve ser lido de arquivo versionado em `backend/src/agent/prompts/`.                 | Teste unitário da escolha do adaptador por env e da leitura do prompt (S3)                                                                     |
| AG-13 | As tools de rede devem usar timeout de 5 s, no máximo 2 redirecionamentos e limite de 512 KB de resposta, e repetir a checagem de AL-09 a cada redirecionamento.                                                              | Teste unitário de `rede-segura.ts` com servidor local (lento, com 3 redirecionamentos, resposta grande, redirecionamento para IP privado) (S4) |
| AG-14 | O `loop.ts` não deve importar SDK de provedor de LLM; só fala com o modelo pela interface dos adaptadores em `llm/` (ADR-0002).                                                                                               | `loop.test.ts` falha se `loop.ts` importar SDK de provedor (S3)                                                                                |
| AG-15 | Se a chamada ao próprio LLM falhar (timeout, `429` ou erro do provedor), então o sistema deve encerrar o loop sem gravar a análise e a API deve responder `503 LLM_INDISPONIVEL` (`specs/api.md`).                            | Teste unitário do loop com LLM falso que lança erro: nenhuma análise gravada; teste de rota conferindo `503 LLM_INDISPONIVEL` (S3)             |

## Schema `Veredito`

Igual à interface `Veredito` de `specs/api.md`; é o schema de parâmetros da tool `registrar_veredito`.

```ts
{
  classificacao: "dangerous" | "suspicious" | "safe" | "inconclusive" | "refused",  // mesmos termos do analyzer
  confianca: number,            // 0 a 1
  marca_imitada: string | null,
  motivos: string[],            // 1 a 5 itens, linguagem simples
  recomendacao: string,         // uma frase de ação
  sinais_de_manipulacao: boolean
}
```
