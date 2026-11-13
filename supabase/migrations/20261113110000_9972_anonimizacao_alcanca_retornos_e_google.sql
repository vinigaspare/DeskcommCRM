-- manifest: a anonimização tira do payload dos retornos agendados e da fila de turnos o motivo, a promessa e o resumo da conversa, cancela o retorno vivo, e grava a intenção de retirar do Google os eventos que o CRM publicou para o titular (tabela calendar_google_retiradas, só servidor), que a rodada do Google e o desconectar da agenda drenam sem avisar convidados

-- ---- anonimização no banco: retornos agendados e eventos publicados no Google (migration 9972) ----
--
-- Cria tabela e funções: ANTES da VARREDURA anon. O acerto de quem já estava
-- anonimizado e a conferência de ponteiros da tabela nova ficam no fim do arquivo.
--
-- 1. `fn_redige_rastros_de_contato_anonimizado` (partindo da 9931, corpo inteiro
-- mais dois passos). O retorno agendado (`cron_jobs`) guarda no payload o motivo,
-- a promessa, a data prometida e o resumo da conversa, que o agente escreve a
-- partir do que a pessoa disse, e a sessão lê a tabela. Na virada esses quatro
-- campos saem do payload, e o retorno que ainda ia disparar é cancelado
-- (`contato_anonimizado`), como a marcação de contato pessoal já fazia. O turno
-- de follow-up que o agendador já copiou para `job_queue` perde os mesmos quatro
-- campos; status, lease e ids ficam, porque são a fila.
--
-- 2. `calendar_google_retiradas`: a intenção de retirar do Google um evento que
-- o CRM publicou. Só servidor (RLS ligada sem policy, nenhum privilégio de
-- navegador). Guarda só identificadores do Google e do compromisso, nenhum dado
-- da pessoa. Quem drena é a rodada do Google (`agenda-google-push`), pela chave
-- de serviço, com `sendUpdates=none`: o titular pediu para ser esquecido, e um
-- aviso de cancelamento seria mais um contato que ele não pediu. Gatilho nunca
-- faz HTTP: a virada só grava a intenção.
--
-- 3. `fn_google_enfileirar_retiradas`: grava a intenção para os compromissos de
-- um contato ou de um conjunto de conexões. Entra só evento cuja identidade o
-- próprio CRM cunhou (`deskcommapp` + id do compromisso); no desconectar, o
-- cancelado já removido e reconhecido fica de fora. O desconectar da agenda chama esta função antes de
-- apagar o token. A anonimização espera um minuto, para não correr com uma
-- publicação que já estava em voo.
--
-- 4. `fn_google_redact_contact` passa a gravar a intenção ANTES de apagar a
-- reivindicação e a projeção; o resto do corpo é o mesmo.
create table if not exists public.calendar_google_retiradas (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  connection_id uuid not null references public.calendar_connections(id) on delete cascade,
  -- `set null`: o compromisso pode sumir antes; a intenção continua valendo.
  appointment_id uuid references public.calendar_appointments(id) on delete set null,
  external_calendar_id text not null check (char_length(external_calendar_id) between 1 and 1024),
  external_event_id text not null check (char_length(external_event_id) between 1 and 1024),
  motivo text not null check (motivo in ('contato_anonimizado', 'agenda_desconectada')),
  tentativas smallint not null default 0 check (tentativas >= 0),
  proxima_em timestamptz not null default now(),
  resultado text check (resultado is null or resultado in ('retirado', 'ja_nao_existia', 'sem_acesso', 'desistiu')),
  criada_em timestamptz not null default now(),
  concluida_em timestamptz,
  constraint calendar_google_retiradas_conclusao check ((resultado is null) = (concluida_em is null)),
  constraint calendar_google_retiradas_evento_key
    unique (organization_id, connection_id, external_calendar_id, external_event_id)
);

create index if not exists idx_calendar_google_retiradas_pendentes
  on public.calendar_google_retiradas (proxima_em)
  where concluida_em is null;
create index if not exists idx_calendar_google_retiradas_conexao
  on public.calendar_google_retiradas (connection_id)
  where concluida_em is null;

comment on table public.calendar_google_retiradas is
  'Nautilus (9972): evento que o CRM publicou no Google e precisa sair de lá (contato anonimizado ou agenda desconectada). Só servidor; guarda apenas identificadores, nunca dado da pessoa.';

alter table public.calendar_google_retiradas enable row level security;
revoke all on table public.calendar_google_retiradas from public, anon, authenticated, service_role;
grant select, insert, update, delete on table public.calendar_google_retiradas to service_role;

create or replace function public.fn_google_enfileirar_retiradas(
  p_org uuid,
  p_motivo text,
  p_conexoes uuid[] default null,
  p_contato uuid default null
) returns integer
language plpgsql
security definer
set search_path to ''
as $$
declare
  v_linhas integer;
begin
  if p_org is null or (p_conexoes is null and p_contato is null) then
    raise exception 'retirada sem organização ou sem recorte' using errcode = '22023';
  end if;

  insert into public.calendar_google_retiradas as r
    (organization_id, connection_id, appointment_id, external_calendar_id, external_event_id, motivo, proxima_em)
  select a.organization_id, a.google_connection_id, a.id, a.google_calendar_id, a.google_event_id, p_motivo,
         now() + case when p_motivo = 'contato_anonimizado' then interval '1 minute' else interval '0' end
    from public.calendar_appointments a
   where a.organization_id = p_org
     and (p_conexoes is null or a.google_connection_id = any (p_conexoes))
     and (p_contato is null or a.contact_id = p_contato)
     and a.google_connection_id is not null
     and a.google_calendar_id is not null
     and a.google_event_id = 'deskcommapp' || replace(a.id::text, '-', '')
     -- No desconectar, o compromisso cancelado cuja remoção o Google já
     -- reconheceu fica de fora. No contato anonimizado, não: o carimbo da
     -- projeção dá a revisão por sincronizada assim que a ficha é anonimizada,
     -- e o cancelado ainda pendente pareceria removido.
     and (p_contato is not null
          or not (a.status = 'cancelled'
                  and a.google_synced_local_revision = a.google_local_revision
                  and a.google_pending_write is null))
  on conflict (organization_id, connection_id, external_calendar_id, external_event_id) do update set
    motivo = excluded.motivo,
    appointment_id = excluded.appointment_id,
    tentativas = 0,
    proxima_em = least(r.proxima_em, excluded.proxima_em),
    resultado = null,
    concluida_em = null;

  get diagnostics v_linhas = row_count;
  return v_linhas;
end
$$;

revoke execute on function public.fn_google_enfileirar_retiradas(uuid, text, uuid[], uuid) from public, anon, authenticated;
grant execute on function public.fn_google_enfileirar_retiradas(uuid, text, uuid[], uuid) to service_role;

create or replace function public.fn_google_redact_contact()
returns trigger language plpgsql security definer set search_path=public as $$
begin
 if new.is_anonymized then
  -- A intenção de retirar do Google vem ANTES: depois do update abaixo a rodada
  -- do Google não olha mais este compromisso, e a cópia ficaria lá.
  perform public.fn_google_enfileirar_retiradas(new.organization_id, 'contato_anonimizado', null, new.id);
  update public.calendar_appointments set google_base_projection=null,google_conflict=null,google_pending_write=null,
   google_claim_epoch=google_claim_epoch+1,google_claim_token=null,google_claim_until=null,google_etag=null,
   google_sync_error='Contato anonimizado. Sincronização interrompida.',guest_email=null
   where organization_id=new.organization_id and contact_id=new.id;
 end if;return new;
end;$$;
revoke all on function public.fn_google_redact_contact() from public,anon,authenticated;

create or replace function public.fn_redige_rastros_de_contato_anonimizado()
  returns trigger
  language plpgsql
  security definer
  set search_path to ''
as $$
begin
  -- O texto que o atendente escreveu para a pessoa. A linha fica; a pendente
  -- não sai mais. Depois de virar `sent`, o corpo já está em `messages`, que a
  -- cascata redige.
  update public.scheduled_messages set
    body = '[mensagem anonimizada]',
    error_message = null,
    cancelled_at = case when status in ('pending', 'sending') then now() else cancelled_at end,
    cancel_reason = case when status in ('pending', 'sending') then 'contato_anonimizado' else cancel_reason end,
    status = case when status in ('pending', 'sending') then 'cancelled' else status end
  where organization_id = new.organization_id and contact_id = new.id;

  -- O evento guarda o payload cru (no Instagram, texto, usuário e id da pessoa).
  -- Quem cancela a espera é a rodada, que também fecha a linha da Atividade.
  update public.automation_rule_waits set
    evento = evento || '{"payload": {}, "metadata": {}}'::jsonb
  where organization_id = new.organization_id and contact_id = new.id;

  delete from public.instagram_comentarios
   where organization_id = new.organization_id and contact_id = new.id;
  delete from public.cliques_em_links
   where organization_id = new.organization_id and contact_id = new.id;
  -- Sem a linha, o segredo guardado no navegador deixa de abrir a conversa.
  delete from public.site_chat_visitors
   where organization_id = new.organization_id and contact_id = new.id;

  -- A nota e o atendente ficam: é o relatório do atendimento. O texto do erro
  -- vem do canal e pode trazer o destinatário.
  update public.csat_surveys set
    error_message = null
  where organization_id = new.organization_id and contact_id = new.id
    and error_message is not null;

  -- A agenda não guarda texto da pessoa; só não pode continuar andando.
  update public.lead_recoveries set
    situacao = 'parada',
    motivo_do_fim = 'contato_anonimizado',
    atualizada_em = now()
  where organization_id = new.organization_id and contact_id = new.id
    and situacao = 'ativa';

  -- O retorno agendado: motivo, promessa, data prometida e resumo saem do
  -- payload, e o que ainda ia disparar é cancelado. `source` e a agenda ficam.
  update public.cron_jobs set
    payload = payload - array['reason', 'promise', 'promised_at', 'context_snapshot'],
    enabled = case when enabled and cancelled_at is null then false else enabled end,
    cancel_reason = case when enabled and cancelled_at is null then 'contato_anonimizado' else cancel_reason end,
    cancelled_at = case when enabled and cancelled_at is null then now() else cancelled_at end,
    updated_at = now()
  where organization_id = new.organization_id and contact_id = new.id
    and (payload ?| array['reason', 'promise', 'promised_at', 'context_snapshot']
         or (enabled and cancelled_at is null));

  -- A cópia que o agendador já pôs na fila de turnos. Status, lease e ids ficam.
  update public.job_queue set
    payload = payload - array['reason', 'promise', 'promised_at', 'context_snapshot']
  where organization_id = new.organization_id and contact_id = new.id
    and kind = 'followup_turn'
    and payload ?| array['reason', 'promise', 'promised_at', 'context_snapshot'];

  return new;
end$$;

revoke execute on function public.fn_redige_rastros_de_contato_anonimizado() from public, anon, authenticated;

notify pgrst, 'reload schema';
-- ---- fim: anonimização no banco, retornos agendados e eventos publicados no Google (migration 9972) ----

-- ---- anonimização no banco: quem já estava anonimizado e os ponteiros da tabela nova (migration 9972) ----
--
-- Sem função nova. Quem já estava anonimizado não passa mais pela virada: o
-- payload dos retornos e da fila perde os quatro campos, o retorno vivo é
-- cancelado, e os eventos que o CRM publicou para essas pessoas entram na fila
-- de retirada do Google. A retirada usa `do nothing`: reaplicar o baseline não
-- reabre o que a rodada já concluiu.
update public.cron_jobs j set
  payload = j.payload - array['reason', 'promise', 'promised_at', 'context_snapshot'],
  enabled = case when j.enabled and j.cancelled_at is null then false else j.enabled end,
  cancel_reason = case when j.enabled and j.cancelled_at is null then 'contato_anonimizado' else j.cancel_reason end,
  cancelled_at = case when j.enabled and j.cancelled_at is null then now() else j.cancelled_at end,
  updated_at = now()
from public.contacts c
where c.id = j.contact_id and c.organization_id = j.organization_id and c.is_anonymized
  and (j.payload ?| array['reason', 'promise', 'promised_at', 'context_snapshot']
       or (j.enabled and j.cancelled_at is null));

update public.job_queue q set
  payload = q.payload - array['reason', 'promise', 'promised_at', 'context_snapshot']
from public.contacts c
where c.id = q.contact_id and c.organization_id = q.organization_id and c.is_anonymized
  and q.kind = 'followup_turn'
  and q.payload ?| array['reason', 'promise', 'promised_at', 'context_snapshot'];

insert into public.calendar_google_retiradas
  (organization_id, connection_id, appointment_id, external_calendar_id, external_event_id, motivo)
select a.organization_id, a.google_connection_id, a.id, a.google_calendar_id, a.google_event_id, 'contato_anonimizado'
  from public.calendar_appointments a
  join public.contacts c on c.id = a.contact_id and c.organization_id = a.organization_id
 where c.is_anonymized
   and a.google_connection_id is not null
   and a.google_calendar_id is not null
   and a.google_event_id = 'deskcommapp' || replace(a.id::text, '-', '')
on conflict (organization_id, connection_id, external_calendar_id, external_event_id) do nothing;

-- A tabela nova aponta para a conexão e para o compromisso: a conferência de que
-- os dois são da mesma empresa nasce com ela.
do $$ begin
  perform public.fn_amarrar_ponteiros_da_empresa();
end $$;

notify pgrst, 'reload schema';
-- ---- fim: anonimização no banco, quem já estava anonimizado e os ponteiros da tabela nova (migration 9972) ----
