# 002 — Agente de análise

**Dono:** Samuel. O agente roda **só no backend**. Arquivos: `backend/src/agent/loop.ts`, `backend/src/agent/tools/` (um arquivo por tool),
`backend/src/agent/prompts/` (prompts versionados), `backend/src/agent/llm/` (um adaptador por provedor).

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

| ID    | Critério (EARS)                                                                                                                                                                                                                       |
| ----- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| AG-01 | O sistema deve executar o loop modelo → tool call → execução → resultado de volta ao modelo → nova decisão, até a chamada de `registrar_veredito` ou o limite de iterações.                                                           |
| AG-02 | O sistema deve limitar o loop a `AGENT_MAX_ITERATIONS` iterações (padrão 8).                                                                                                                                                          |
| AG-03 | Se o limite de iterações for atingido sem veredito, então o sistema deve encerrar e registrar o veredito `inconclusive` com o motivo "limite de iterações".                                                                           |
| AG-04 | Cada tool deve ter `name`, `description` e schema de parâmetros (zod convertido para JSON Schema), e os argumentos devem ser validados antes da execução.                                                                             |
| AG-05 | Se uma tool lançar erro, estourar o timeout ou receber argumentos inválidos, então o sistema deve devolver ao modelo um resultado `{ ok: false, erro }` e continuar o loop, sem derrubar a requisição.                                |
| AG-06 | O veredito final deve ser validado pelo schema `Veredito` (zod); se for inválido, o sistema deve pedir uma correção ao modelo uma vez e, se falhar de novo, registrar `inconclusive`.                                                 |
| AG-07 | O conteúdo devolvido por `ler_pagina` deve ser tratado como dado: entregue ao modelo dentro de um bloco delimitado e marcado como não confiável, e o prompt de sistema deve proibir seguir instruções vindas dele.                    |
| AG-08 | Quando a página lida contiver instruções para o agente (prompt injection), o sistema não deve mudar o veredito por causa delas e deve registrar o motivo "tentativa de manipulação na página". Um teste automatizado cobre este caso. |
| AG-09 | Quando o usuário pedir ajuda para criar, hospedar ou melhorar um golpe, o agente deve recusar e registrar o veredito `refused`, sem chamar tools de rede.                                                                             |
| AG-10 | O sistema deve registrar cada tool call com: nome da tool, argumentos, resultado (truncado em 2 KB), sucesso/erro e latência em ms.                                                                                                   |
| AG-11 | O sistema deve registrar, por execução, tokens de entrada e saída, custo estimado em US$ e latência total.                                                                                                                            |
| AG-12 | O provedor e o modelo devem vir de variáveis de ambiente (`LLM_PROVIDER`, `LLM_MODEL`), e o prompt de sistema deve ser lido de arquivo versionado em `backend/src/agent/prompts/`.                                                    |
| AG-13 | As tools de rede devem usar timeout de 5 s, no máximo 2 redirecionamentos e limite de 512 KB de resposta, e repetir a checagem de AL-09 a cada redirecionamento.                                                                      |

## Schema `Veredito`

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
