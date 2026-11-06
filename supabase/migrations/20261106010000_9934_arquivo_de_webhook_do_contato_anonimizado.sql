-- manifest: A anonimização alcança o arquivo de webhooks: corpo, payload, cabeçalhos e o external_id do WAHA, que traz o telefone, saem na hora, e a linha na fila de reprocessamento não traz a mensagem de volta.
--
-- O arquivo guarda o corpo cru de todo webhook, e a cascata nunca o tocou. Havia dois
-- restos depois de anonimizar: o corpo, até a retenção esvaziá-lo em 7 dias, e o
-- `external_id` do WAHA, que traz o telefone (`false_<telefone>@c.us_<hash>`) e fica até
-- a linha ser apagada, em 90 dias. Medido no crm-teste em 06/11/2026: 457 de 457 linhas
-- de mensagem do WAHA.
--
-- A tabela não tem `contact_id`, então a linha se acha pelo que identifica a pessoa. O
-- gatilho lê os valores de ANTES da virada: `old` traz telefone, e-mail e `wa_lid`, e a
-- cascata só apaga `contact_phones` e zera `messages.external_id` depois de atualizar
-- `contacts`. Telefone e `wa_lid` alcançaram 453 das 457 linhas no crm-teste.
--
-- Quem já estava anonimizado não tem backfill: o que identificava a linha já saiu da
-- ficha. Para esses valem os prazos da retenção.
--
-- Fica de fora do export do titular de propósito. O arquivo é forense, sem dono por
-- pessoa, e o que ele carrega de cada um já é entregue por `messages` e
-- `webhook_lead_captures`.
create or replace function public.fn_redigir_arquivo_de_webhook(p_org uuid, p_contatos uuid[], p_termos text[])
  returns void
  language plpgsql
  security definer
  set search_path to ''
as $$
declare
  v_termos text[];
begin
  -- Identificador curto casaria com linha de outra pessoa.
  select coalesce(array_agg(distinct lower(t)), '{}') into v_termos
    from unnest(p_termos) as t
   where length(t) >= 8;

  -- Só o `external_id` do WAHA sai: nos outros provedores ele não traz pessoa e é a
  -- chave com que a rota descarta a reentrega.
  -- Linha na fila do webhook-replay morre aqui, sem aviso: reprocessar traria de volta
  -- a mensagem de quem acabou de ser anonimizado.
  update public.webhook_events_log w set
    raw_body = null,
    payload_parsed = null,
    headers = null,
    external_id = case when w.provider = 'waha' then null else w.external_id end,
    archived_at = coalesce(w.archived_at, now()),
    status = case when w.status = 'error' then 'dead' else w.status end,
    error_message = case when w.status = 'error' then 'contato_anonimizado' else w.error_message end
  where w.organization_id = p_org
    and (
      (w.provider = 'waha' and w.external_id is not null and (
        exists (select 1 from unnest(v_termos) as t where position(t in lower(w.external_id)) > 0)
        or w.external_id in (
          select m.external_id
            from public.messages m
            join public.conversations c on c.organization_id = m.organization_id and c.id = m.conversation_id
           where m.organization_id = p_org
             and c.contact_id = any(p_contatos)
             and m.external_id is not null)))
      or (w.raw_body is not null
        and exists (select 1 from unnest(v_termos) as t where position(t in lower(w.raw_body)) > 0))
    );
end$$;

revoke execute on function public.fn_redigir_arquivo_de_webhook(uuid, uuid[], text[]) from public, anon, authenticated;

create or replace function public.fn_contato_anonimizado_redige_arquivo_de_webhook()
  returns trigger
  language plpgsql
  security definer
  set search_path to ''
as $$
declare
  v_contatos uuid[];
  v_termos text[];
begin
  -- A mesclagem deixa o webhook antigo com o telefone do secundário.
  select array_agg(c.id) into v_contatos
    from public.contacts c
   where c.organization_id = new.organization_id and (c.id = new.id or c.is_merged_into = new.id);

  select coalesce(array_agg(t), '{}') into v_termos
    from (
      select unnest(public.fn_telefone_variantes(old.phone_number)) as t
      union all select old.wa_lid
      union all select old.email
      union all select regexp_replace(old.social_identity, '^.*:', '')
      union all select unnest(public.fn_telefone_variantes(s.phone_number))
        from public.contacts s where s.organization_id = new.organization_id and s.is_merged_into = new.id
      union all select s.wa_lid
        from public.contacts s where s.organization_id = new.organization_id and s.is_merged_into = new.id
      union all select s.email
        from public.contacts s where s.organization_id = new.organization_id and s.is_merged_into = new.id
      union all select unnest(public.fn_telefone_variantes(p.phone_number))
        from public.contact_phones p where p.organization_id = new.organization_id and p.contact_id = any(v_contatos)
      union all select p.wa_lid
        from public.contact_phones p where p.organization_id = new.organization_id and p.contact_id = any(v_contatos)
    ) as termos;

  perform public.fn_redigir_arquivo_de_webhook(new.organization_id, v_contatos, v_termos);
  return null;
end$$;

revoke execute on function public.fn_contato_anonimizado_redige_arquivo_de_webhook() from public, anon, authenticated;

drop trigger if exists trg_contacts_anonimizado_redige_arquivo_de_webhook on public.contacts;
create trigger trg_contacts_anonimizado_redige_arquivo_de_webhook
  after update of is_anonymized on public.contacts
  for each row
  when (new.is_anonymized = true and coalesce(old.is_anonymized, false) = false)
  execute function public.fn_contato_anonimizado_redige_arquivo_de_webhook();

comment on column public.webhook_events_log.raw_body is
  'Corpo cru como o provedor mandou. NULL = existiu e foi descartado pela retenção ou pela anonimização do contato; `archived_at` diz quando.';
