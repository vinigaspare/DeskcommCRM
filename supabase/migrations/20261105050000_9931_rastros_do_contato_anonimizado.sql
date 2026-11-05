-- manifest: **Nautilus: a anonimização alcança o que as funcionalidades novas guardam da pessoa.** Na virada de `is_anonymized`: `scheduled_messages` tem o texto redigido e a pendente cancelada (motivo novo `contato_anonimizado`); `automation_rule_waits` perde payload e metadata do evento; `instagram_comentarios`, `cliques_em_links` e `site_chat_visitors` são apagadas; `csat_surveys` perde só `error_message`; a agenda ativa de `lead_recoveries` é encerrada. Essas tabelas ganharam FK para `contacts` sem decisão, e os invariantes de LGPD reprovavam a `main`. O mesmo efeito é aplicado a quem já estava anonimizado. Idempotente.

-- Motivo novo de cancelamento da mensagem agendada.
alter table public.scheduled_messages drop constraint if exists scheduled_messages_motivo_conhecido;
alter table public.scheduled_messages add constraint scheduled_messages_motivo_conhecido
  check (cancel_reason is null or cancel_reason in ('atendente', 'cliente_respondeu', 'sem_acesso', 'contato_anonimizado'));

-- O mesmo desenho da 9918: a virada de `is_anonymized` é a porta por onde o
-- pedido formal e o botão da ficha passam.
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

  return new;
end$$;

revoke execute on function public.fn_redige_rastros_de_contato_anonimizado() from public, anon, authenticated;

drop trigger if exists trg_contacts_anonimizado_redige_rastros on public.contacts;
create trigger trg_contacts_anonimizado_redige_rastros
  after update of is_anonymized on public.contacts
  for each row
  when (new.is_anonymized = true and coalesce(old.is_anonymized, false) = false)
  execute function public.fn_redige_rastros_de_contato_anonimizado();

-- Quem já estava anonimizado não passa mais pela virada.
update public.scheduled_messages s set
  body = '[mensagem anonimizada]',
  error_message = null,
  cancelled_at = case when s.status in ('pending', 'sending') then now() else s.cancelled_at end,
  cancel_reason = case when s.status in ('pending', 'sending') then 'contato_anonimizado' else s.cancel_reason end,
  status = case when s.status in ('pending', 'sending') then 'cancelled' else s.status end
from public.contacts c
where c.id = s.contact_id and c.organization_id = s.organization_id and c.is_anonymized
  and (s.body <> '[mensagem anonimizada]' or s.error_message is not null or s.status in ('pending', 'sending'));

update public.automation_rule_waits w set
  evento = w.evento || '{"payload": {}, "metadata": {}}'::jsonb
from public.contacts c
where c.id = w.contact_id and c.organization_id = w.organization_id and c.is_anonymized
  and (w.evento -> 'payload' is distinct from '{}'::jsonb or w.evento -> 'metadata' is distinct from '{}'::jsonb);

delete from public.instagram_comentarios t using public.contacts c
 where c.id = t.contact_id and c.organization_id = t.organization_id and c.is_anonymized;
delete from public.cliques_em_links t using public.contacts c
 where c.id = t.contact_id and c.organization_id = t.organization_id and c.is_anonymized;
delete from public.site_chat_visitors t using public.contacts c
 where c.id = t.contact_id and c.organization_id = t.organization_id and c.is_anonymized;

update public.csat_surveys t set error_message = null
from public.contacts c
where c.id = t.contact_id and c.organization_id = t.organization_id and c.is_anonymized
  and t.error_message is not null;

update public.lead_recoveries t set
  situacao = 'parada',
  motivo_do_fim = 'contato_anonimizado',
  atualizada_em = now()
from public.contacts c
where c.id = t.contact_id and c.organization_id = t.organization_id and c.is_anonymized
  and t.situacao = 'ativa';
