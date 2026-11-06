-- manifest: **Nautilus: a anonimização alcança o `event_log`.** O texto da mensagem, o telefone (`external_id`), o comentário do Instagram, o usuário, as etiquetas e o valor de campo personalizado ficavam legíveis no payload para sempre, porque a tabela não tem poda. Sai só a chave de dado de pessoa, por gatilho em `contacts.is_anonymized` e em `messages.body`; a linha, o status, os ids e as chaves de trava (`rule_id`, `ancora`) ficam, então nada volta para a fila nem é reenviado. O mesmo efeito é aplicado a quem já estava anonimizado. Idempotente.

-- O que NÃO sai, e por quê:
--   `ancora`, `rule_id`, `dias`, `silencio_desde`, `etapa_desde`: a trava de
--   `lead-time-triggers`. O negócio do anonimizado segue aberto, e sem a âncora
--   o cron reemite.
--   `service_origin`, `appointment_revision`, os UUIDs: `fn_service_event_origin`
--   e o circuito de saúde leem daqui, e o UUID aponta para a ficha já anônima.
--   `status`, `attempts`, `consumed_by`, `next_attempt_at`, `created_at`: são a
--   fila. Evento pendente continua pendente, e o consumidor roda sem o dado.
--
-- `valor` e `date` saem de `lead.date_field_due` sem soltar a trava: sem `valor`,
-- o cron usa a chave antiga (regra + negócio), que é mais estrita e não rearma.
create or replace function public.fn_redigir_eventos_do_contato(p_org uuid, p_contato uuid)
  returns void
  language plpgsql
  security definer
  set search_path to ''
as $$
declare
  c_do_contato constant text[] := array[
    'text', 'titulo', 'usuario', 'igsid', 'comment_id', 'phone_number',
    'added_tags', 'tags', 'local_date', 'justification'];
  c_do_negocio constant text[] := array['title', 'added_tags', 'tags', 'valor', 'date'];
  c_da_conversa constant text[] := array['body_preview', 'metadata'];
  v_contatos uuid[];
begin
  -- A mesclagem deixa o evento antigo apontando para o secundário.
  select coalesce(array_agg(c.id), '{}') into v_contatos
    from public.contacts c
   where c.organization_id = p_org and (c.id = p_contato or c.is_merged_into = p_contato);

  update public.event_log e set
    payload = e.payload - c_do_contato,
    last_error = null
  where e.organization_id = p_org
    and e.entity_kind = 'contact'
    and e.entity_id = any(v_contatos)
    and (e.payload ?| c_do_contato or e.last_error is not null);

  -- Os mesmos negócios que a cascata redige. `lead` é o que o `fn_log_event` grava.
  update public.event_log e set
    payload = e.payload - c_do_negocio,
    last_error = null
  where e.organization_id = p_org
    and e.entity_kind in ('crm_lead', 'lead')
    and e.entity_id in (
      select l.id from public.crm_leads l
       where l.organization_id = p_org and l.contact_id = any(v_contatos)
      union
      select k.lead_id from public.crm_lead_links k
       where k.organization_id = p_org and k.target_kind = 'contact' and k.target_id = any(v_contatos))
    and (e.payload ?| c_do_negocio or e.last_error is not null);

  update public.event_log e set
    payload = e.payload - c_da_conversa,
    last_error = null
  where e.organization_id = p_org
    and e.entity_kind in ('conversation', 'conversation_note')
    and e.entity_id in (
      select c.id from public.conversations c
       where c.organization_id = p_org and c.contact_id = any(v_contatos))
    and (e.payload ?| c_da_conversa or e.last_error is not null);
end$$;

revoke execute on function public.fn_redigir_eventos_do_contato(uuid, uuid) from public, anon, authenticated;

create or replace function public.fn_contato_anonimizado_redige_eventos()
  returns trigger
  language plpgsql
  security definer
  set search_path to ''
as $$
begin
  perform public.fn_redigir_eventos_do_contato(new.organization_id, new.id);
  return null;
end$$;

revoke execute on function public.fn_contato_anonimizado_redige_eventos() from public, anon, authenticated;

drop trigger if exists trg_contacts_anonimizado_redige_eventos on public.contacts;
create trigger trg_contacts_anonimizado_redige_eventos
  after update of is_anonymized on public.contacts
  for each row
  when (new.is_anonymized = true and coalesce(old.is_anonymized, false) = false)
  execute function public.fn_contato_anonimizado_redige_eventos();

-- Pela mensagem, e não pelo contato: a mensagem de grupo mora na conversa do grupo,
-- e o remetente sai do `metadata` na mesma redação. Toda redação grava este rótulo,
-- então o evento acompanha qualquer caminho que redija a mensagem.
create or replace function public.fn_mensagem_redigida_limpa_evento()
  returns trigger
  language plpgsql
  security definer
  set search_path to ''
as $$
declare
  c_da_mensagem constant text[] := array['body_preview', 'external_id', 'contact', 'provider_conversation_id'];
begin
  update public.event_log e set
    payload = e.payload - c_da_mensagem,
    last_error = null
  where e.organization_id = new.organization_id
    and e.entity_kind = 'message'
    and e.entity_id = new.id
    and (e.payload ?| c_da_mensagem or e.last_error is not null);
  return null;
end$$;

revoke execute on function public.fn_mensagem_redigida_limpa_evento() from public, anon, authenticated;

drop trigger if exists trg_messages_redigida_limpa_evento on public.messages;
create trigger trg_messages_redigida_limpa_evento
  after update of body on public.messages
  for each row
  when (new.body = '[mensagem anonimizada]' and old.body is distinct from new.body)
  execute function public.fn_mensagem_redigida_limpa_evento();

-- Quem já estava anonimizado não passa mais pelas viradas.
do $$
declare
  c record;
begin
  for c in select organization_id, id from public.contacts where is_anonymized loop
    perform public.fn_redigir_eventos_do_contato(c.organization_id, c.id);
  end loop;
end $$;

update public.event_log e set
  payload = e.payload - array['body_preview', 'external_id', 'contact', 'provider_conversation_id'],
  last_error = null
from public.messages m
where m.body = '[mensagem anonimizada]'
  and e.organization_id = m.organization_id
  and e.entity_kind = 'message'
  and e.entity_id = m.id
  and (e.payload ?| array['body_preview', 'external_id', 'contact', 'provider_conversation_id'] or e.last_error is not null);
