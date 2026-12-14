# Gate operacional pré-ativação — Mural de golpes

> **Estado atual:** o mural permanece **desligado por padrão** (`MURAL_HABILITADO=false`).
> Este documento é um **gate operacional obrigatório** antes de habilitar o mural em produção.
> Nenhuma alteração em produção deve ser feita como parte do S7.

## 1. Critérios obrigatórios antes de habilitar (`MURAL_HABILITADO=true`)

A flag só pode ser ativada em produção quando todos os itens abaixo estiverem concluídos e validados pela dupla:

- [ ] **Validação completa do I7 (site):** tela de prévia não editável com aviso fixo, confirmação explícita (`confirmado: true`), listagem pública e tratamento dos erros `409 JA_PUBLICADA`, `409 PROPOSTA_INVALIDA`, `422 ANALISE_NAO_ELEGIVEL` e `429 LIMITE_EXCEDIDO`.
- [ ] **Validação dos limites:** confirmar em ambiente real os limites próprios do mural — gravações por IP/minuto, leituras anônimas por IP/minuto em `GET /api/mural` e o teto diário persistido (`TETO_DIARIO_MURAL`, padrão 200 publicações/dia).
- [ ] **Monitoramento básico ativo:** acompanhar erros `4xx`/`5xx` nas rotas `/api/mural*`, volume diário de publicações em relação ao teto e canal definido para receber reportes de falso positivo.
- [ ] **Responsável operacional definido:** nomear formalmente quem tem acesso administrativo autorizado ao banco para executar retiradas e quem aprova cada remoção (aprovação em dupla).

## 2. Riscos conhecidos a acompanhar

1. **`X-Cliente-Id` autodeclarado:** o cabeçalho é um UUID gerado pelo próprio cliente, sem autenticação. Um ator mal-intencionado pode trocar de UUID a cada pedido; na prática, o freio contra abuso de escrita vem do limite por IP e do teto diário.
2. **Teto diário compartilhado:** o teto de publicações por dia (`TETO_DIARIO_MURAL`, padrão 200) é global entre todos os clientes. Abuso ou pico de tráfego pode esgotar o teto e bloquear novas propostas/publicações legítimas com `429 LIMITE_EXCEDIDO` até a virada do dia (a leitura pública `GET /api/mural` continua funcionando).
3. **Falso positivo / risco de difamação:** mesmo exigindo `dangerous`, confiança ≥ 0,8, `sinais_de_manipulacao: false` e bloqueando domínios oficiais, sufixos privados da PSL e plataformas conhecidas (`PLATAFORMAS_NAO_PUBLICAVEIS` — lista intencionalmente pequena e **não exaustiva**), um site legítimo ou hospedagem compartilhada fora da lista ainda pode aparecer por erro do agente.

## 3. Checklist para remover um alerta indevido (runbook)

Não existe endpoint administrativo de remoção nesta entrega. Toda retirada é operacional, manual e exige aprovação prévia.

1. **Desligar a flag se for urgente:** havendo risco reputacional imediato ou múltiplos alertas indevidos, defina `MURAL_HABILITADO=false` na configuração do ambiente e reinicie o serviço para tirar as rotas do mural do ar enquanto o caso é tratado.
2. **Pausa e conferência do relato:** não remova registros às pressas. Pause, valide o reporte e identifique o domínio desarmado exato e o motivo (falso positivo, domínio oficial, plataforma compartilhada não listada etc.).
3. **Responsável autorizado e aprovação:** acione o responsável operacional definido e obtenha **aprovação formal** da outra pessoa da dupla antes de qualquer escrita no banco de produção.
4. **Conferir o alvo no banco (somente leitura):** com acesso administrativo ao Postgres, consulte `publicacoes_mural` filtrando pelo `dominio_desarmado` (ex.: `exemplo[.]com[.]br`) e confira `id`, `dominio_desarmado`, `marca` e `publicada_em` para garantir que apenas o registro indevido será afetado.
5. **Remoção por administrador (somente após aprovação):** após a aprovação registrada, remova a linha específica em `publicacoes_mural` pelo `id` conferido.
6. **Considerar efeito da constraint única e do cache (até 30 s):**
   - **Constraint única (`publicacoes_mural_dominio_uq`):** o índice único em `dominio_desarmado` impede duplicidade enquanto o registro existir. Depois da remoção, o domínio volta a poder ser publicado caso outra proposta seja confirmada. Se o domínio não puder voltar ao mural (site legítimo recorrente ou plataforma compartilhada), adicione-o à política de bloqueio/oficiais em PR próprio antes de reativar.
   - **Cache de leitura (até 30 s):** `GET /api/mural` responde com `Cache-Control: public, max-age=30` e usa cache em memória por até 30 segundos (`CACHE_MURAL_TTL_MS = 30_000`), invalidado apenas em novas publicações no mesmo processo. Uma remoção manual no banco pode levar **até 30 segundos** para sumir da listagem pública (ou desaparece imediatamente após reinício do serviço).
7. **Confirmar ausência após a expiração do cache:** aguarde mais de 30 segundos (ou o reinício do serviço) e consulte `GET /api/mural` para confirmar que o domínio removido não aparece mais na resposta.
8. **Registrar o ocorrido sem copiar dados pessoais:** registre em nota operacional apenas data/hora, `dominio_desarmado` removido, motivo resumido, quem aprovou, quem executou e se é necessário atualizar a lista de domínios bloqueados. **Nunca** copie dados pessoais (mensagem original, CPF, telefone, e-mail, URL completa ou `cliente_id`).
