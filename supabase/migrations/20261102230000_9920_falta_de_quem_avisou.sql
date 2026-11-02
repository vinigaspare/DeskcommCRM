-- manifest: **Nautilus (6.4 do pós-virada): falta de quem avisou que não vem.** O agente registra no compromisso que o cliente avisou que não vem (`fn_appointment_absence_notice`, prova = última mensagem recebida do contato depois da última mudança). Passado o horário com tolerância, o cron `agenda-falta-avisada` marca a falta sozinho (`fn_appointment_absence_to_no_show`), só se ninguém remarcou depois do aviso, com origem `contact_notice`, e emite o mesmo `appointment.outcome_confirmed` que liga a recuperação de no-show. O gatilho `fn_appointment_stamp` aceita esse único caso sem pessoa logada. Idempotente.

alter table public.calendar_appointments
  add column if not exists absence_notice_at timestamptz,
  add column if not exists absence_notice_message_id uuid references public.messages(id) on delete set null,
  add column if not exists absence_notice_revision bigint;

comment on column public.calendar_appointments.absence_notice_at is
  'Nautilus (9920): quando o cliente avisou, na conversa, que não vem. Vale só para a revisão em absence_notice_revision: remarcar apaga o efeito.';

create or replace function public.fn_appointment_stamp()
returns trigger language plpgsql security definer set search_path=public as $$
declare changed boolean; actor uuid;
begin
 if new.contact_id is not null and not exists(select 1 from public.contacts where id=new.contact_id and organization_id=new.organization_id) then
  raise exception 'appointment_contact_scope' using errcode='23503'; end if;
 if new.conversation_id is not null and not exists(select 1 from public.conversations where id=new.conversation_id and organization_id=new.organization_id and contact_id=new.contact_id and not is_group and (auth.uid() is null or public.fn_can_view_conversation(organization_id,assigned_to_user_id))) then
  raise exception 'appointment_conversation_scope' using errcode='23503'; end if;
 if tg_op='INSERT' then
  new.revision:=1;
  -- Legado importado sem autoria não vira fato certificado.
  new.outcome_source_kind:=null; new.outcome_user_id:=null; new.outcome_message_id:=null;
  new.outcome_recorded_at:=null;
  return new;
 end if;
 changed:=row(new.starts_at,new.ends_at,new.status,new.contact_id,new.conversation_id) is distinct from row(old.starts_at,old.ends_at,old.status,old.contact_id,old.conversation_id);
 new.revision:=old.revision+case when changed then 1 else 0 end;
 new.revision_started_at:=case when changed then clock_timestamp() else old.revision_started_at end;
 if changed then new.confirmation_next_at:=null; end if;
 if new.status is distinct from old.status and new.status in ('completed','no_show') then
  actor:=auth.uid();
  -- 9920 (6.4 do pós-virada): a falta do cliente que AVISOU que não vem e não
  -- remarcou. Só pela fn_appointment_absence_to_no_show (marca de transação),
  -- só sem sessão de pessoa, só com o aviso valendo para esta revisão.
  if actor is null and new.status='no_show' and old.status in ('pending','confirmed')
     and current_setting('app.falta_avisada',true)=new.id::text
     and old.absence_notice_at is not null and old.absence_notice_revision=old.revision then
   if new.starts_at>now() then raise exception 'appointment_not_started' using errcode='22023'; end if;
   new.outcome_user_id:=null; new.outcome_recorded_at:=clock_timestamp();
   new.outcome_source_kind:='contact_notice'; new.outcome_message_id:=old.absence_notice_message_id;
   return new;
  end if;
  if actor is null or not public.fn_role_at_least(new.organization_id,'agent') or not public.fn_support_write_allowed(new.organization_id) then
   raise exception 'appointment_human_confirmation_required' using errcode='42501'; end if;
  if new.starts_at>now() then raise exception 'appointment_not_started' using errcode='22023'; end if;
  new.outcome_user_id:=actor; new.outcome_recorded_at:=clock_timestamp();
  new.outcome_source_kind:=case when new.outcome_message_id is null then 'user' else 'contact_message' end;
  if new.outcome_message_id is not null and not exists(
   select 1 from public.messages m join public.conversations c on c.id=m.conversation_id and c.organization_id=m.organization_id
   where m.id=new.outcome_message_id and m.organization_id=new.organization_id and m.contact_id=new.contact_id
    and (new.conversation_id is null or m.conversation_id=new.conversation_id)
    and m.direction='inbound' and m.service_revision is not null and m.service_revision=c.service_revision
    and m.demanda_id is not distinct from c.current_demanda_id and m.created_at>=old.revision_started_at
    and not c.is_group and public.fn_can_view_conversation(c.organization_id,c.assigned_to_user_id)
  ) then raise exception 'appointment_message_not_evidence' using errcode='42501'; end if;
 elsif changed then
  new.outcome_source_kind:=null; new.outcome_user_id:=null; new.outcome_message_id:=null;
  new.outcome_recorded_at:=null;
 else
  new.outcome_source_kind:=old.outcome_source_kind;
  -- SET NULL por retenção da FK é erosão de referência, não nova autoria.
  new.outcome_user_id:=case when new.outcome_user_id is null and not exists(select 1 from auth.users where id=old.outcome_user_id) then null else old.outcome_user_id end;
  new.outcome_message_id:=case when new.outcome_message_id is null and not exists(select 1 from public.messages where id=old.outcome_message_id and organization_id=old.organization_id) then null else old.outcome_message_id end;
  new.outcome_recorded_at:=old.outcome_recorded_at;
 end if;
 return new;
end; $$;

-- O agente registra o aviso. A prova é a última mensagem RECEBIDA do próprio
-- contato depois da última mudança do compromisso: o modelo não passa id.
create or replace function public.fn_appointment_absence_notice(p_org uuid, p_id uuid)
returns jsonb language plpgsql security definer set search_path=public as $$
declare a public.calendar_appointments; prova uuid;
begin
 select * into a from public.calendar_appointments where organization_id=p_org and id=p_id for update;
 if not found then raise exception 'appointment_not_found' using errcode='P0002'; end if;
 if a.status not in ('pending','confirmed') then raise exception 'appointment_not_active' using errcode='22023'; end if;
 if a.contact_id is null then raise exception 'appointment_without_contact' using errcode='22023'; end if;
 select m.id into prova from public.messages m
  where m.organization_id=p_org and m.contact_id=a.contact_id and m.direction='inbound'
    and m.created_at>=a.revision_started_at
  order by m.created_at desc limit 1;
 if prova is null then raise exception 'appointment_message_not_evidence' using errcode='42501'; end if;
 update public.calendar_appointments
    set absence_notice_at=clock_timestamp(), absence_notice_message_id=prova, absence_notice_revision=a.revision
  where organization_id=p_org and id=p_id returning * into a;
 return jsonb_build_object('id',a.id,'absence_notice_at',a.absence_notice_at,'revision',a.revision,'starts_at',a.starts_at);
end $$;
revoke execute on function public.fn_appointment_absence_notice(uuid,uuid) from public, anon, authenticated;
grant execute on function public.fn_appointment_absence_notice(uuid,uuid) to service_role;

-- O cron transforma o aviso em falta depois do horário. Mesmo evento da falta
-- marcada pela equipe (appointment.outcome_confirmed), que é o que liga a
-- recuperação de no-show que já existe.
create or replace function public.fn_appointment_absence_to_no_show(p_org uuid, p_id uuid, p_grace_minutes integer default 30)
returns jsonb language plpgsql security definer set search_path=public as $$
declare a public.calendar_appointments; origin jsonb; event_id uuid; anterior text;
begin
 select * into a from public.calendar_appointments where organization_id=p_org and id=p_id for update;
 anterior:=a.status;
 if not found or a.status not in ('pending','confirmed') or a.absence_notice_at is null
    or a.absence_notice_revision is distinct from a.revision
    or a.starts_at + make_interval(mins => greatest(coalesce(p_grace_minutes,30),0)) > now() then
  return jsonb_build_object('marcado',false);
 end if;
 perform set_config('app.falta_avisada', p_id::text, true);
 update public.calendar_appointments set status='no_show' where organization_id=p_org and id=p_id returning * into a;
 perform set_config('app.falta_avisada', '', true);
 update public.followup_enrollments set status='cancelled',cancel_reason='O compromisso mudou. Revise o próximo passo.',completed_at=now(),next_eval_at=null,claimed_until=null
  where organization_id=p_org and appointment_id=p_id and appointment_revision<>a.revision and status in ('active','waiting_reply','paused_handoff','paused_manual');
 update public.agent_inbox_items set status='resolved',resolved_at=now()
  where organization_id=p_org and ref_kind='appointment' and ref_id=p_id and status='open';
 if a.contact_id is not null then
  origin:=jsonb_build_object('kind','command','observed',public.fn_service_observe_command(p_org,a.contact_id));
  insert into public.event_log(organization_id,event_type,entity_kind,entity_id,payload)
   values(p_org,'appointment.outcome_confirmed','appointment',p_id,
    jsonb_build_object('appointment_revision',a.revision,'service_origin',origin)) returning id into event_id;
 end if;
 return jsonb_build_object('marcado',true,'anterior',anterior,'revision',a.revision,'contact_id',a.contact_id,'event_id',event_id,'time_zone',a.time_zone,'event_type_id',a.event_type_id);
end $$;
revoke execute on function public.fn_appointment_absence_to_no_show(uuid,uuid,integer) from public, anon, authenticated;
grant execute on function public.fn_appointment_absence_to_no_show(uuid,uuid,integer) to service_role;

create index if not exists calendar_appointments_absence_notice_idx
  on public.calendar_appointments (starts_at)
  where absence_notice_at is not null and status in ('pending','confirmed');
