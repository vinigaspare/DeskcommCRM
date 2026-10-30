-- manifest: **Nautilus: a mensagem agendada que se repete toda semana.** `scheduled_messages` ganha `repeticao` (null = uma vez só; `semanal`) e `serie_id` (o id da primeira da série). Quando uma semanal sai, ou é cancelada porque o cliente respondeu, a rodada `cron/scheduled-messages` cria a próxima da série 7 dias depois, com o mesmo texto, autor e opção de cancelar. Cancelar pelo atendente encerra a série (só a próxima existe, e é ela que se cancela). Falha, falta de acesso e empresa parada também encerram: a série não segue escondida de quem a vê falhar. O índice único `(serie_id, send_at)` faz duas rodadas nunca criarem a mesma ocorrência. Sem função nova, então o espelho fica no fim do `baseline.sql`. Idempotente.

alter table public.scheduled_messages
  add column if not exists repeticao text,
  add column if not exists serie_id uuid;

alter table public.scheduled_messages
  drop constraint if exists scheduled_messages_repeticao_conhecida;
alter table public.scheduled_messages
  add constraint scheduled_messages_repeticao_conhecida
  check (repeticao is null or repeticao = 'semanal');

-- Uma ocorrência por série e horário: a rodada repetida não duplica a próxima.
create unique index if not exists scheduled_messages_serie_ocorrencia_uk
  on public.scheduled_messages (serie_id, send_at)
  where serie_id is not null;

comment on column public.scheduled_messages.repeticao is
  'null = sai uma vez. semanal = ao sair (ou ser cancelada porque o cliente respondeu), a rodada cria a próxima 7 dias depois, na mesma serie_id.';
comment on column public.scheduled_messages.serie_id is
  'Id da primeira mensagem da série semanal. null na mensagem que sai uma vez só.';

notify pgrst, 'reload schema';
