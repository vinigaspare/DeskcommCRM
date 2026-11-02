do $$
declare
  org uuid := gen_random_uuid(); contato uuid := gen_random_uuid(); sessao uuid := gen_random_uuid();
  conversa uuid := gen_random_uuid(); ap1 uuid := gen_random_uuid(); ap2 uuid := gen_random_uuid();
  r jsonb; a public.calendar_appointments; eventos int; falhou boolean;
begin
  insert into public.organizations(id, slug, legal_name, display_name) values (org, 'org-9920', 'Org 9920', 'Org 9920');
  insert into public.contacts(id, organization_id, name, phone_number) values (contato, org, 'Cliente Teste', '+5511999990000');
  insert into public.channel_sessions(id, organization_id, webhook_secret_encrypted, provider) values (sessao, org, '\x00', 'site');
  insert into public.conversations(id, organization_id, contact_id, channel_session_id) values (conversa, org, contato, sessao);

  -- ap1: começou há 1 hora, confirmado, com o contato.
  insert into public.calendar_appointments(id, organization_id, title, starts_at, ends_at, status, contact_id, conversation_id)
  values (ap1, org, 'Consulta', now() - interval '60 minutes', now() - interval '30 minutes', 'confirmed', contato, conversa);

  -- 1. Sem mensagem do cliente depois da marcação, o aviso é recusado.
  falhou := false;
  begin perform public.fn_appointment_absence_notice(org, ap1);
  exception when others then falhou := sqlerrm = 'appointment_message_not_evidence'; end;
  if not falhou then raise exception 'caso 1: aviso sem prova devia ser recusado'; end if;

  -- 2. Com a mensagem do cliente, o aviso é registrado na revisão atual.
  insert into public.messages(organization_id, conversation_id, channel_session_id, contact_id, type, direction, body)
  values (org, conversa, sessao, contato, 'text', 'inbound', 'não vou poder ir');
  r := public.fn_appointment_absence_notice(org, ap1);
  select * into a from public.calendar_appointments where id = ap1;
  if a.absence_notice_at is null or a.absence_notice_revision is distinct from a.revision or a.absence_notice_message_id is null then
    raise exception 'caso 2: aviso não gravado: %', r; end if;

  -- 3. Dentro da tolerância (90 min), ainda não vira falta.
  r := public.fn_appointment_absence_to_no_show(org, ap1, 90);
  if (r->>'marcado')::boolean then raise exception 'caso 3: marcou antes da tolerância'; end if;

  -- 4. Fora da tolerância (30 min), vira falta, com origem contact_notice e o evento da recuperação.
  r := public.fn_appointment_absence_to_no_show(org, ap1, 30);
  select * into a from public.calendar_appointments where id = ap1;
  select count(*) into eventos from public.event_log where organization_id = org and entity_id = ap1 and event_type = 'appointment.outcome_confirmed';
  if not (r->>'marcado')::boolean or a.status <> 'no_show' or a.outcome_source_kind <> 'contact_notice'
     or a.outcome_recorded_at is null or a.outcome_user_id is not null or eventos <> 1 or r->>'anterior' <> 'confirmed' then
    raise exception 'caso 4: falta não marcada como esperado: % status=% origem=% eventos=%', r, a.status, a.outcome_source_kind, eventos; end if;

  -- 5. Rodar de novo não faz nada (idempotente).
  r := public.fn_appointment_absence_to_no_show(org, ap1, 30);
  if (r->>'marcado')::boolean then raise exception 'caso 5: marcou duas vezes'; end if;

  -- 6. Remarcar depois do aviso apaga o efeito.
  insert into public.calendar_appointments(id, organization_id, title, starts_at, ends_at, status, contact_id, conversation_id)
  values (ap2, org, 'Retorno', now() - interval '61 minutes', now() - interval '31 minutes', 'confirmed', contato, conversa);
  insert into public.messages(organization_id, conversation_id, channel_session_id, contact_id, type, direction, body)
  values (org, conversa, sessao, contato, 'text', 'inbound', 'não consigo');
  perform public.fn_appointment_absence_notice(org, ap2);
  update public.calendar_appointments set starts_at = now() - interval '59 minutes', ends_at = now() - interval '29 minutes' where id = ap2;
  r := public.fn_appointment_absence_to_no_show(org, ap2, 30);
  select * into a from public.calendar_appointments where id = ap2;
  if (r->>'marcado')::boolean or a.status <> 'confirmed' then raise exception 'caso 6: remarcado virou falta'; end if;

  -- 7. Falta sem a marca da função continua exigindo pessoa.
  falhou := false;
  begin update public.calendar_appointments set status = 'no_show' where id = ap2;
  exception when others then falhou := sqlerrm = 'appointment_human_confirmation_required'; end;
  if not falhou then raise exception 'caso 7: falta sem pessoa e sem aviso passou'; end if;

  raise notice 'cenário 9920: 7 casos ok';
end $$;

-- 8. Só o servidor chama as duas funções.
select
  has_function_privilege('anon', 'public.fn_appointment_absence_notice(uuid,uuid)', 'execute') as anon_aviso,
  has_function_privilege('authenticated', 'public.fn_appointment_absence_notice(uuid,uuid)', 'execute') as auth_aviso,
  has_function_privilege('anon', 'public.fn_appointment_absence_to_no_show(uuid,uuid,integer)', 'execute') as anon_falta,
  has_function_privilege('authenticated', 'public.fn_appointment_absence_to_no_show(uuid,uuid,integer)', 'execute') as auth_falta,
  has_function_privilege('service_role', 'public.fn_appointment_absence_to_no_show(uuid,uuid,integer)', 'execute') as servico_falta;
