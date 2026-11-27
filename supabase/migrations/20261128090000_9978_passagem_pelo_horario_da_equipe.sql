-- manifest: Motivo `horario_da_equipe` na passagem para a equipe: o agente no modo `fora` da janela (atende só fora do horário da equipe) passa a conversa quando a mensagem chega no horário dela, e a varredura da abertura passa a conversa da IA que ficou sem desfecho. O cliente não pediu uma pessoa. Só reconstrói o CHECK de `passagens_de_atendimento.motivo_codigo`; idempotente.
-- ---- passagem pelo horário da equipe (migration 9978) ----
--
-- Par de `MOTIVOS_DA_PASSAGEM`/`FRASE_DO_MOTIVO` em `lib/escalacao/passagem.ts`.
-- No `baseline.sql` o valor entra no bloco único da constraint (e no CHECK
-- inline do `create table`), como na 0693 e na 9953.
alter table public.passagens_de_atendimento
  drop constraint if exists passagens_de_atendimento_motivo_codigo_check;
alter table public.passagens_de_atendimento
  add constraint passagens_de_atendimento_motivo_codigo_check
  check (motivo_codigo in (
    'requested_human','suspected_optout','orcamento_de_ia','low_sentiment',
    'low_confidence','critical_stage','legal_mention','refund_mention',
    'caso_escalado','verificacao_manual','limite_de_turnos','horario_da_equipe'));

notify pgrst, 'reload schema';
-- ---- fim: passagem pelo horário da equipe (migration 9978) ----
