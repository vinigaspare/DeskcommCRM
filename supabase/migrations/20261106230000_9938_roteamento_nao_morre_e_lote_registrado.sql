-- manifest: **Roteamento não morre pelo dreno de outro, e mover em lote não fica pendente.** O reclamador genérico matava evento de rodízio no teto de tentativas e deixava a conversa sem dono para sempre; `lead.bulk_moved` faltava na lista de registro.

create or replace function public.fn_event_log_e_registro(p_event_type text)
returns boolean
language sql
immutable
set search_path to 'public', 'pg_temp'
as $$
  select p_event_type = any (array[
    -- IA e agente
    'ai.responded',
    'ai_agent.created',
    'ai_agent.published',
    'ai_agent.run_completed',
    'ai_agent.run_failed',
    'ai_agent.run_started',
    -- agente (harness) — o motor registra quando não há negócio para pendurar
    'agent.activity_unrouted',
    -- canal e conversa
    'channel_session.status_changed',
    'conversation.claimed',
    'conversation.transferred',
    'whatsapp.chat_id_not_recognized',
    'whatsapp.conversation_mark_failed',
    -- contato, lead, organização e plataforma ('lead.reopened' saiu na 0534: ele ganhou consumidor)
    'contact.anonymized',
    'contact.created',
    'contact.deleted',
    'contact.updated',
    'crm.activity_write_failed',
    'incident.resolved',
    'lead.bulk_assigned',
    'lead.bulk_deleted',
    'lead.bulk_moved',
    'lead.bulk_tagged',
    'lead.risk_backlog_seeded',
    'lead.updated',
    'org.updated',
    'tenant.onboarded',
    'tenant.reactivated',
    'tenant.suspended',
    'user.profile_updated',
    -- mensagem ('message.failed' saiu aqui na 0417: ele ganhou consumidor)
    'message.outbound',
    'message.sending',
    'message.sent',
    -- LGPD
    'lgpd.export_delivered',
    'lgpd.export_generated',
    'lgpd.redact_applied',
    'lgpd.redact_failed'
  ]::text[]);
$$;

revoke all on function public.fn_event_log_e_registro(text) from public, anon;
grant execute on function public.fn_event_log_e_registro(text) to authenticated, service_role;

update public.event_log
   set status = 'done'
 where status = 'pending'
   and event_type = 'lead.bulk_moved';

-- ---- Roteamento morto pelo dreno genérico volta à fila (migration 9938) ----
-- O reclamador de `lib/event-log/drain.ts` varria todos os tipos e matava o
-- evento de rodízio que já estava no teto de tentativas. Só revive o que ele
-- matou, com a conversa ainda sem dono, uma linha por conversa e sem colidir com
-- o índice único de pedido em aberto.
with mortos as (
  select distinct on (e.organization_id, e.entity_id) e.id
    from public.event_log e
    join public.conversations c
      on c.id = e.entity_id and c.organization_id = e.organization_id
   where e.event_type = 'conversation.routing_requested'
     and e.status = 'dead'
     and e.last_error like 'tentativa não voltou%'
     and c.assigned_to_user_id is null
     and c.status in ('open', 'pending')
     and not exists (
       select 1 from public.event_log a
        where a.organization_id = e.organization_id
          and a.entity_id = e.entity_id
          and a.event_type = 'conversation.routing_requested'
          and a.status in ('pending', 'processing')
     )
   order by e.organization_id, e.entity_id, e.created_at desc
)
update public.event_log e
   set status = 'pending', attempts = 0, last_error = null, next_attempt_at = null
  from mortos m
 where e.id = m.id;
