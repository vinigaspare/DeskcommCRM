-- manifest: Toda referência entre tabelas da empresa passa a ser conferida no banco: item, lançamento, forma de pagamento, recorrência, mensagem e etapa do negócio só apontam para objeto da mesma empresa, e a etapa, para o mesmo funil. A identidade do Instagram só muda pelo servidor. A finalização da comanda, o retorno idempotente da reserva, a devolução da passagem e a resposta da pesquisa passam a cobrar a regra das rotas, e a anonimização tira os trechos de conhecimento da conversa. Achados de integridade entre empresas da auditoria de 04/11/2026. Gatilho em vez de chave composta, porque a linha antiga divergente não pode derrubar a atualização.

-- Referência a objeto de outra tabela da empresa: a chave estrangeira simples não
-- passa pela RLS, então aceitava o id de outra empresa, e o RESTRICT passava a
-- proteger a linha alheia contra a exclusão da empresa dona. Só confere a coluna que
-- mudou, para linha antiga divergente não travar a edição do resto. O erro é o mesmo
-- para id inexistente e id de outra empresa, com o código que as rotas já traduzem.
-- Os argumentos do gatilho vêm em pares: coluna e tabela, ou coluna e `membro`.
create or replace function public.fn_referencia_da_mesma_empresa()
returns trigger language plpgsql security definer set search_path = '' as $f$
declare
  v_novo jsonb := to_jsonb(new);
  v_velho jsonb := case when tg_op = 'UPDATE' then to_jsonb(old) end;
  v_mudou_org boolean := tg_op = 'UPDATE' and new.organization_id is distinct from old.organization_id;
  v_coluna text;
  v_tabela text;
  v_id uuid;
  v_achou boolean;
  i integer := 0;
begin
  while i < tg_nargs loop
    v_coluna := tg_argv[i];
    v_tabela := tg_argv[i + 1];
    i := i + 2;
    v_id := (v_novo ->> v_coluna)::uuid;
    if v_id is null
       or (tg_op = 'UPDATE' and not v_mudou_org and (v_novo -> v_coluna) is not distinct from (v_velho -> v_coluna)) then
      continue;
    end if;
    if v_tabela = 'membro' then
      -- Quem já saiu da empresa continua valendo: o serviço foi prestado por ele.
      v_achou := exists (select 1 from public.user_organizations uo
                          where uo.user_id = v_id and uo.organization_id = new.organization_id)
              or exists (select 1 from public.platform_admins p where p.user_id = v_id);
    elsif to_regclass('public.' || v_tabela) is null then
      continue;
    else
      execute format('select exists (select 1 from public.%I t where t.id = $1 and t.organization_id = $2)', v_tabela)
        into v_achou using v_id, new.organization_id;
    end if;
    if not v_achou then
      raise exception 'referencia_fora_da_empresa' using errcode = '23503';
    end if;
  end loop;
  return new;
end $f$;
revoke execute on function public.fn_referencia_da_mesma_empresa() from public, anon, authenticated;

-- As tabelas da comanda nascem na instalação do módulo. A regra mora aqui e roda no
-- fim de toda provisão, inclusive onde o módulo já estava instalado. Referência
-- anulável que aponta para outra empresa é limpa antes; o que é obrigatório fica como
-- está e deixa de pesar, porque a finalização só lê o que é da própria empresa.
create or replace function public.fn_financeiro_amarrar_empresa()
returns void language plpgsql set search_path = public as $f$
begin
  if to_regclass('public.sales') is not null then
    update public.sales s set contact_id = null
      from public.contacts c
     where c.id = s.contact_id and c.organization_id <> s.organization_id;
    update public.sales s set appointment_id = null
      from public.calendar_appointments a
     where a.id = s.appointment_id and a.organization_id <> s.organization_id;
    update public.sales s set payment_method_id = null
      from public.payment_methods m
     where m.id = s.payment_method_id and m.organization_id <> s.organization_id and s.status <> 'finalized';
    update public.financial_entries e set sale_id = null
      from public.sales s
     where s.id = e.sale_id and s.organization_id <> e.organization_id;
    drop trigger if exists trg_referencia_da_mesma_empresa on public.sales;
    create trigger trg_referencia_da_mesma_empresa
      before insert or update of organization_id, contact_id, appointment_id, payment_method_id on public.sales
      for each row execute function public.fn_referencia_da_mesma_empresa(
        'contact_id', 'contacts', 'appointment_id', 'calendar_appointments', 'payment_method_id', 'payment_methods');
  end if;

  if to_regclass('public.sale_items') is not null then
    update public.sale_items i set event_type_id = null
      from public.calendar_event_types t
     where t.id = i.event_type_id and t.organization_id <> i.organization_id;
    drop trigger if exists trg_referencia_da_mesma_empresa on public.sale_items;
    create trigger trg_referencia_da_mesma_empresa
      before insert or update of organization_id, sale_id, event_type_id, attendant_user_id on public.sale_items
      for each row execute function public.fn_referencia_da_mesma_empresa(
        'sale_id', 'sales', 'event_type_id', 'calendar_event_types', 'attendant_user_id', 'membro');
    -- `not valid`: linha antiga negativa não derruba a atualização, e linha nova não entra.
    if not exists (select 1 from pg_constraint
                    where conname = 'sale_items_total_nao_negativo' and conrelid = 'public.sale_items'::regclass) then
      alter table public.sale_items
        add constraint sale_items_total_nao_negativo check (total_cents >= 0) not valid;
    end if;
  end if;

  if to_regclass('public.commission_rules') is not null then
    drop trigger if exists trg_referencia_da_mesma_empresa on public.commission_rules;
    create trigger trg_referencia_da_mesma_empresa
      before insert or update of organization_id, event_type_id, attendant_user_id on public.commission_rules
      for each row execute function public.fn_referencia_da_mesma_empresa(
        'event_type_id', 'calendar_event_types', 'attendant_user_id', 'membro');
  end if;
end $f$;
revoke execute on function public.fn_financeiro_amarrar_empresa() from public, anon, authenticated, service_role;

create or replace function public.fn_proteger_modulo_provisionado()
returns void language plpgsql set search_path = public as $f$
begin
  perform public.fn_proteger_tabelas_de_organizacao();
  perform public.fn_financeiro_aplicar_papeis();
  perform public.fn_financeiro_amarrar_empresa();
  perform public.fn_aplicar_travas_de_suporte();
  perform public.fn_aplicar_mfa_provada();
end $f$;
revoke execute on function public.fn_proteger_modulo_provisionado() from public, anon, authenticated, service_role;

-- A finalização soma e comissiona só os itens da própria empresa.
create or replace function public.fn_finalizar_comanda(
  p_org uuid,
  p_sale uuid,
  p_payment_method uuid,
  p_loyalty_points integer default 0
)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  -- ⚠️ `record` e NÃO `public.sales%rowtype`, por D7 da ADR-0002: a tabela é do
  -- módulo e não existe onde ele não está instalado, e `%rowtype` é resolvido na
  -- CRIAÇÃO da função (medido em Postgres 15: `relation does not exist`).
  -- `record` não é um afrouxo: os campos são lidos por nome, e a função só roda
  -- onde a comanda existe — o guard logo abaixo recusa o resto.
  v_sale       record;
  v_conta      uuid;
  v_plano      uuid;
  v_total      bigint;
  v_item       record;
  v_entry      uuid;
begin
  if auth.uid() is null or not public.fn_role_at_least(p_org, 'agent') then
    raise exception 'comanda_forbidden' using errcode = '42501';
  end if;
  if to_regclass('public.sales') is null then
    raise exception 'modulo_nao_instalado' using errcode = 'P0001',
      hint = 'O módulo financeiro não está instalado nesta instalação.';
  end if;

  -- FOR UPDATE: duas finalizações simultâneas da mesma comanda geravam
  -- lançamento em dobro. O lock é o que torna esta função idempotente de fato,
  -- e não só na intenção.
  select * into v_sale from public.sales
   where id = p_sale and organization_id = p_org
   for update;

  if not found then
    raise exception 'comanda_nao_encontrada' using errcode = 'P0002';
  end if;
  if v_sale.status = 'finalized' then
    -- Não é erro: quem chamou duas vezes recebe o mesmo desfecho.
    return jsonb_build_object('sale_id', v_sale.id, 'ja_finalizada', true);
  end if;
  if v_sale.status = 'cancelled' then
    raise exception 'comanda_cancelada' using errcode = '22023';
  end if;

  select account_id into v_conta from public.payment_methods
   where id = p_payment_method and organization_id = p_org and is_active;
  if not found then
    raise exception 'forma_de_pagamento_invalida' using errcode = '22023';
  end if;
  if v_conta is null then
    -- A forma existe e não diz para onde o dinheiro vai. Recusar aqui é melhor
    -- que escolher uma conta por conta própria.
    raise exception 'forma_sem_conta'
      using errcode = '22023',
            hint = 'Esta forma de pagamento ainda não tem conta de destino. Defina em Configurações → Financeiro.';
  end if;

  select coalesce(sum(total_cents), 0) into v_total
    from public.sale_items where sale_id = p_sale and organization_id = p_org;
  v_total := greatest(v_total - coalesce(v_sale.discount_cents, 0), 0);

  -- (1) a venda
  update public.sales
     set status = 'finalized',
         finalized_at = now(),
         payment_method_id = p_payment_method,
         total_cents = v_total
   where id = p_sale;

  -- (2) a comissão por item, com o percentual CONGELADO na inclusão
  for v_item in
    select * from public.sale_items where sale_id = p_sale and organization_id = p_org and attendant_user_id is not null
  loop
    insert into public.commissions
      (organization_id, sale_item_id, attendant_user_id, percent, amount_cents)
    values (
      p_org, v_item.id, v_item.attendant_user_id, v_item.commission_percent,
      -- Sobre o item, NUNCA sobre o desconto da comanda: um desconto de caixa
      -- não pode reduzir o que quem atendeu combinou.
      floor(v_item.total_cents * v_item.commission_percent / 100.0)
    )
    on conflict (sale_item_id) do nothing;
  end loop;

  -- (3) a entrada na conta que a FORMA DE PAGAMENTO determina
  select id into v_plano from public.account_plans
   where organization_id = p_org and direction = 'in' and is_active
   order by created_at limit 1;

  insert into public.financial_entries
    (organization_id, account_id, account_plan_id, sale_id, direction, amount_cents,
     currency, description, status, paid_at, origin, created_by_user_id)
  values (
    p_org, v_conta, v_plano, p_sale, 'in', greatest(v_total, 1),
    v_sale.currency, format('Comanda #%s', v_sale.number), 'paid', now(), 'sale', auth.uid()
  )
  returning id into v_entry;

  -- (4) o ponto de fidelidade, idempotente pela chave da comanda
  if p_loyalty_points > 0 and v_sale.contact_id is not null then
    insert into public.loyalty_ledger
      (organization_id, contact_id, points, reason, sale_id, idempotency_key, created_by_user_id)
    values (
      p_org, v_sale.contact_id, p_loyalty_points, 'Comanda finalizada', p_sale,
      format('sale:%s', p_sale), auth.uid()
    )
    on conflict do nothing;
  end if;

  -- (5) o agendamento conclui — e SÓ se ainda estiver de pé.
  if v_sale.appointment_id is not null then
    update public.calendar_appointments
       set status = 'completed', outcome_recorded_at = now()
     where id = v_sale.appointment_id
       and organization_id = p_org
       -- A guarda que o sistema de origem não tinha em todos os caminhos:
       -- cancelado e faltou são desfechos DECIDIDOS, e faturar não os desfaz.
       and status not in ('cancelled', 'no_show');
  end if;

  return jsonb_build_object(
    'sale_id', v_sale.id,
    'number', v_sale.number,
    'total_cents', v_total,
    'entry_id', v_entry
  );
end $$;
revoke execute on function public.fn_finalizar_comanda(uuid, uuid, uuid, integer) from public, anon;
grant execute on function public.fn_finalizar_comanda(uuid, uuid, uuid, integer) to authenticated;

-- A etapa do negócio é da mesma empresa e do mesmo funil. Vale para toda escrita, com
-- a mesma regra da rota unitária: trocar de funil é pelo clone. Linha antiga divergente
-- segue editável, e só o próximo movimento precisa cair numa etapa coerente.
create or replace function public.fn_lead_etapa_do_proprio_funil()
returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if tg_op = 'UPDATE'
     and new.stage_id is not distinct from old.stage_id
     and new.pipeline_id is not distinct from old.pipeline_id
     and new.organization_id is not distinct from old.organization_id then
    return new;
  end if;
  if not exists (
    select 1 from public.crm_stages s
     where s.id = new.stage_id
       and s.organization_id = new.organization_id
       and s.pipeline_id = new.pipeline_id
  ) then
    raise exception 'etapa_fora_do_funil' using errcode = 'PT422';
  end if;
  return new;
end;
$$;
revoke execute on function public.fn_lead_etapa_do_proprio_funil() from public, anon, authenticated;

-- Mensagem só existe em conversa, contato e canal da própria empresa. Gatilho e não
-- chave composta: a chave reescreveria o índice de uma tabela grande a cada instalação,
-- e não trataria a linha antiga divergente.
create or replace function public.fn_mensagem_so_liga_a_propria_empresa()
returns trigger language plpgsql security definer set search_path = '' as $f$
declare
  v_mudou_org boolean := tg_op = 'UPDATE' and new.organization_id is distinct from old.organization_id;
begin
  if (tg_op = 'INSERT' or v_mudou_org or new.conversation_id is distinct from old.conversation_id)
     and not exists (select 1 from public.conversations c
                      where c.id = new.conversation_id and c.organization_id = new.organization_id) then
    raise exception 'mensagem_fora_da_empresa' using errcode = '42501';
  end if;
  if (tg_op = 'INSERT' or v_mudou_org or new.contact_id is distinct from old.contact_id)
     and not exists (select 1 from public.contacts c
                      where c.id = new.contact_id and c.organization_id = new.organization_id) then
    raise exception 'mensagem_fora_da_empresa' using errcode = '42501';
  end if;
  if (tg_op = 'INSERT' or v_mudou_org or new.channel_session_id is distinct from old.channel_session_id)
     and not exists (select 1 from public.channel_sessions s
                      where s.id = new.channel_session_id and s.organization_id = new.organization_id) then
    raise exception 'mensagem_fora_da_empresa' using errcode = '42501';
  end if;
  return new;
end $f$;
revoke execute on function public.fn_mensagem_so_liga_a_propria_empresa() from public, anon, authenticated;

-- Mensagem de entrada é fala do cliente e só o servidor a grava. A emissão do evento já
-- recusa a comum, mas sai antes na reação, no histórico importado e no grupo. Roda depois
-- da RLS e de `trg_messages_emit_event`, que seguem dando a resposta de sempre.
create or replace function public.fn_entrada_so_pelo_servidor()
returns trigger language plpgsql set search_path = '' as $f$
begin
  if auth.uid() is not null then
    raise exception 'mensagem_de_entrada_so_pelo_servidor' using errcode = '42501';
  end if;
  return null;
end $f$;
revoke execute on function public.fn_entrada_so_pelo_servidor() from public, anon, authenticated;

-- A identidade da conta do Instagram decide o roteamento do webhook e a regra de uma
-- conta por empresa, e só o retorno do login prova a posse. A sessão continua podendo
-- arquivar e mudar o resto da linha, mas não cria, não troca e não reativa a identidade.
create or replace function public.fn_identidade_do_instagram_so_pelo_servidor()
returns trigger language plpgsql set search_path = '' as $f$
begin
  if current_user not in ('authenticated', 'anon') then
    return new;
  end if;
  if tg_op = 'INSERT' then
    if new.provider = 'instagram' or new.instagram_account_id is not null or new.instagram_token_encrypted is not null then
      raise exception 'identidade_do_instagram_so_pelo_servidor' using errcode = '42501';
    end if;
    return new;
  end if;
  if (new.provider is distinct from old.provider and 'instagram' in (new.provider, old.provider))
     or new.instagram_account_id is distinct from old.instagram_account_id
     or new.instagram_token_encrypted is distinct from old.instagram_token_encrypted
     or (old.provider = 'instagram' and old.archived_at is not null and new.archived_at is null) then
    raise exception 'identidade_do_instagram_so_pelo_servidor' using errcode = '42501';
  end if;
  return new;
end $f$;
revoke execute on function public.fn_identidade_do_instagram_so_pelo_servidor() from public, anon, authenticated;

-- O retorno idempotente da reserva não entrega o compromisso que a leitura recusaria.
create or replace function public.fn_calendar_service_book(p_org uuid,p_actor jsonb,p_input jsonb,p_execution jsonb default null)
returns jsonb language plpgsql security definer set search_path=public as $$
declare t public.calendar_event_types;a public.calendar_appointments;fact jsonb;occurrence uuid;contact uuid:=(p_input->>'contact_id')::uuid;
  type_id uuid:=(p_input->>'event_type_id')::uuid;start_at timestamptz:=(p_input->>'starts_at')::timestamptz;
  participant text;participant_name text:=nullif(trim(p_input->>'participant_name'),'');command_key text:=p_input->>'operation_key';
begin
  perform public.fn_calendar_service_assert_actor(p_org,p_actor,'agent');
  if contact is null or command_key is null or length(command_key)>500 or not exists(select 1 from public.contacts where organization_id=p_org and id=contact and not is_anonymized)
    then raise exception 'service_contact_not_found' using errcode='P0002';end if;
  perform public.fn_service_lock(p_org,contact);
  perform public.fn_calendar_service_lock(p_org);
  -- Anonimização pode ter aguardado a mesma trava enquanto o pedido esperava.
  if not exists(select 1 from public.contacts where organization_id=p_org and id=contact and not is_anonymized)
    then raise exception 'service_contact_not_found' using errcode='P0002';end if;
  if p_input->>'conversation_id' is not null and not exists(select 1 from public.conversations where organization_id=p_org
    and id=(p_input->>'conversation_id')::uuid and contact_id=contact and not is_group)
    then raise exception 'service_conversation_not_found' using errcode='P0002';end if;
  if p_actor->>'type'='ai_agent' and (p_actor->>'api_token_id' is null or p_actor->>'native_job' is not null or p_execution is not null)
    and (not public.fn_calendar_service_execution_current(p_org,contact,p_execution)
      or (p_actor->>'native_job' is not null and p_execution->'job'->>'id' is distinct from p_actor->>'native_job'))
    then raise exception 'service_execution_stale' using errcode='42501';end if;
  participant:=contact::text||':'||coalesce(lower(regexp_replace(participant_name,'\s+',' ','g')),'primary');
  -- Retry de comando também confere o conteúdo; não devolve uma operação alheia.
  select * into a from public.calendar_appointments where organization_id=p_org and service_operation_key=command_key;
  if found then
    if a.service_operation_request is distinct from jsonb_build_object('event_type_id',type_id,'contact_id',contact,'starts_at',start_at,'participant_key',participant)
      then raise exception 'service_idempotency_conflict' using errcode='PT409';end if;
    if p_actor->>'type'='user' and auth.uid() is not null and a.created_by_user_id is distinct from auth.uid()
      and not public.fn_can_view_appointment(p_org,a.owner_user_id) and not public.fn_colegas_podem_mexer_na_agenda(p_org)
      then raise exception 'appointment_do_colega' using errcode='42501';end if;
    return to_jsonb(a)||jsonb_build_object('deduplicated',true);
  end if;
  select * into t from public.calendar_event_types where organization_id=p_org and id=type_id;
  if not found then raise exception 'service_not_found' using errcode='P0002';end if;
  -- A pessoa já reservada é encontrada antes de consumir vaga ou exigir outro profissional.
  select * into a from public.calendar_appointments where organization_id=p_org and event_type_id=type_id and starts_at=start_at
    and participant_key=participant and status in ('pending','confirmed');
  if found then
    if p_actor->>'type'='user' and auth.uid() is not null and a.created_by_user_id is distinct from auth.uid()
      and not public.fn_can_view_appointment(p_org,a.owner_user_id) and not public.fn_colegas_podem_mexer_na_agenda(p_org)
      then raise exception 'appointment_do_colega' using errcode='42501';end if;
    return to_jsonb(a)||jsonb_build_object('deduplicated',true);
  end if;
  if p_input?'expected_revision' and t.service_revision is distinct from (p_input->>'expected_revision')::bigint then raise exception 'service_stale' using errcode='PT409';end if;
  fact:=public.fn_calendar_service_check(p_org,type_id,start_at,(p_input->>'owner_user_id')::uuid);
  if not coalesce((fact->>'available')::boolean,false) then raise exception '%',fact->>'reason' using errcode='PT409';end if;
  if p_actor->>'type'='user' and fact->>'owner_user_id' is not null and fact->>'owner_user_id' is distinct from p_actor->>'id'
    and not exists(select 1 from public.user_organizations where organization_id=p_org and user_id=(p_actor->>'id')::uuid
      and revoked_at is null and role in ('manager','admin')) and not public.fn_colegas_podem_mexer_na_agenda(p_org)
    then raise exception 'appointment_do_colega' using errcode='42501';end if;
  occurrence:=public.fn_calendar_service_occurrence(p_org,type_id,fact);
  insert into public.calendar_appointments(organization_id,event_type_id,title,starts_at,ends_at,time_zone,status,owner_user_id,contact_id,conversation_id,
    description,notes,location_kind,location_details,guest_email,meeting_delivery,created_by_kind,created_by_user_id,source,service_occurrence_id,participant_key,participant_name,
    service_booking_mode,service_capacity_rule,service_capacity_limit,service_rule_revision,service_destination_calendar_id,service_publication_mode,service_requires_confirmation,service_operation_key,service_operation_request)
    values(p_org,type_id,coalesce(nullif(p_input->>'title',''),t.name||case when participant_name is null then '' else ' · '||participant_name end),start_at,(fact->>'ends_at')::timestamptz,t.service_timezone,
      case when t.requires_confirmation then 'pending' else 'confirmed' end,(fact->>'owner_user_id')::uuid,contact,(p_input->>'conversation_id')::uuid,
      nullif(trim(p_input->>'description'),''),nullif(p_input->>'notes',''),t.location_kind,
      case when p_input?'location_details' then nullif(trim(p_input->>'location_details'),'') else t.location_details end,
      nullif(trim(p_input->>'guest_email'),''),coalesce(p_input->'meeting_delivery',jsonb_build_object('state','none')),
      case when p_actor->>'type'='user' then 'user' when p_actor->>'type'='ai_agent' then 'ai' else 'system' end,
      case when p_actor->>'type'='user' then (p_actor->>'id')::uuid else null end,
      case when p_actor->>'type'='user' then 'ui' else 'mcp' end,occurrence,participant,participant_name,
      t.booking_mode,fact->>'capacity_rule',(fact->>'capacity_limit')::integer,t.service_revision,(fact->>'destination_calendar_id')::uuid,t.service_publication_mode,t.requires_confirmation,command_key,
      jsonb_build_object('event_type_id',type_id,'contact_id',contact,'starts_at',start_at,'participant_key',participant))
    returning * into a;
  return to_jsonb(a)||jsonb_build_object('deduplicated',false,'service_facts',fact);
end $$;

create or replace function public.fn_passagem_devolvida(
  p_organization_id uuid,
  p_conversation_id uuid
) returns integer
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_fechadas integer;
begin
  -- Mesmo padrão de `fn_conversation_assign`: quando há sessão, ela precisa ser
  -- de um membro `agent`+ da organização. Sem sessão (worker com service key) a
  -- checagem não se aplica — quem tem a chave já tem tudo.
  if auth.uid() is not null
     and not public.fn_role_at_least(p_organization_id, 'agent') then
    raise exception 'caller_not_authorized_for_org'
      using hint = 'caller must be an active agent+ member of the organization';
  end if;

  -- A mesma regra da rota de devolver: quem não vê a conversa não fecha a passagem
  -- dela, e conversa de outro dono só é devolvida por gerente ou acima.
  if auth.uid() is not null and not exists (
    select 1 from public.conversations c
     where c.id = p_conversation_id
       and c.organization_id = p_organization_id
       and public.fn_can_view_conversation(c.organization_id, c.assigned_to_user_id)
       and (c.assigned_to_user_id is null
            or c.assigned_to_user_id = auth.uid()
            or public.fn_role_at_least(p_organization_id, 'manager'))
  ) then
    raise exception 'caller_not_authorized_for_conversation' using errcode = '42501';
  end if;

  update public.passagens_de_atendimento
     set reconhecido_em = now()
   where organization_id = p_organization_id
     and conversation_id = p_conversation_id
     and reconhecido_em is null;
  get diagnostics v_fechadas = row_count;

  update public.agent_inbox_items
     set status = 'resolved',
         resolved_at = now()
   where organization_id = p_organization_id
     and kind = 'handoff'
     and ref_kind = 'conversation'
     and ref_id = p_conversation_id
     and status = 'open';

  return v_fechadas;
end;
$$;

create or replace function public.fn_csat_resposta_antes_de_entrar()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_nota smallint;
  v_pesquisa uuid;
  v_revisao bigint;
begin
  -- Só a fala real do cliente, gravada pelo servidor, responde à pesquisa.
  if new.direction <> 'inbound' or new.service_revision is not null or new.conversation_id is null
     or auth.uid() is not null
     or new.type = 'reaction'
     or coalesce(new.metadata->>'historico_importado', '') = 'true' then
    return new;
  end if;
  v_nota := public.fn_csat_nota_da_resposta(new.body);
  if v_nota is null then
    return new;
  end if;
  select s.id, s.service_revision into v_pesquisa, v_revisao
    from public.csat_surveys s
    join public.conversations c
      on c.id = s.conversation_id and c.organization_id = s.organization_id
   where s.organization_id = new.organization_id
     and s.conversation_id = new.conversation_id
     and s.status = 'sent'
     and s.sent_at > now() - interval '24 hours'
     and c.status in ('closed', 'resolved', 'archived')
     and c.service_revision = s.service_revision
   order by s.sent_at desc
   limit 1
   for update of s;
  if v_pesquisa is null then
    return new;
  end if;
  update public.csat_surveys
     set status = 'answered',
         score = v_nota,
         answered_at = coalesce(new.sent_at, now()),
         answer_message_id = new.id
   where id = v_pesquisa and organization_id = new.organization_id;
  -- A nota pertence ao episódio encerrado: com a revisão preenchida,
  -- `fn_service_inbound` sai cedo e a conversa não reabre.
  new.service_revision := v_revisao;
  return new;
end;
$$;

-- O trecho de conhecimento copia a fala da conversa e não tem chave para ela. Na virada
-- de `is_anonymized`, que é a porta do botão e do pedido formal, os trechos saem e a
-- conversa deixa de alimentar a base.
create or replace function public.fn_contato_anonimizado_remove_trechos_do_rag()
returns trigger language plpgsql security definer set search_path = '' as $f$
begin
  delete from public.ai_chunks t
    using public.conversations v, public.contacts c
   where t.organization_id = new.organization_id
     and v.organization_id = new.organization_id
     and c.organization_id = new.organization_id
     and v.contact_id = c.id
     and (c.id = new.id or c.is_merged_into = new.id)
     and t.metadata ->> 'conversation_id' = v.id::text;
  update public.conversations v
     set usable_for_rag = false, usable_for_rag_marked_at = null, usable_for_rag_marked_by = null
    from public.contacts c
   where v.organization_id = new.organization_id
     and c.organization_id = new.organization_id
     and v.contact_id = c.id
     and (c.id = new.id or c.is_merged_into = new.id)
     and v.usable_for_rag;
  return null;
end $f$;
revoke execute on function public.fn_contato_anonimizado_remove_trechos_do_rag() from public, anon, authenticated;

-- Referência anulável que aponta para outra empresa é limpa. Recorrência presa a conta
-- alheia sai de ativa, porque o cron recusaria o lançamento dela todo mês. Lançamento com
-- conta alheia fica: a coluna é obrigatória, e só quem conhece o caso decide o destino.
update public.financial_entries e set account_plan_id = null
  from public.account_plans p
 where p.id = e.account_plan_id and p.organization_id <> e.organization_id;
update public.financial_entries e set reverses_entry_id = null
  from public.financial_entries o
 where o.id = e.reverses_entry_id and o.organization_id <> e.organization_id;
update public.recurring_entries r set account_plan_id = null
  from public.account_plans p
 where p.id = r.account_plan_id and p.organization_id <> r.organization_id;
update public.recurring_entries r set is_active = false
  from public.financial_accounts a
 where a.id = r.account_id and a.organization_id <> r.organization_id and r.is_active;
update public.payment_methods m set account_id = null
  from public.financial_accounts a
 where a.id = m.account_id and a.organization_id <> m.organization_id;

drop trigger if exists trg_referencia_da_mesma_empresa on public.financial_entries;
create trigger trg_referencia_da_mesma_empresa
  before insert or update of organization_id, account_id, account_plan_id, reverses_entry_id, sale_id on public.financial_entries
  for each row execute function public.fn_referencia_da_mesma_empresa(
    'account_id', 'financial_accounts', 'account_plan_id', 'account_plans',
    'reverses_entry_id', 'financial_entries', 'sale_id', 'sales');
drop trigger if exists trg_referencia_da_mesma_empresa on public.payment_methods;
create trigger trg_referencia_da_mesma_empresa
  before insert or update of organization_id, account_id on public.payment_methods
  for each row execute function public.fn_referencia_da_mesma_empresa('account_id', 'financial_accounts');
drop trigger if exists trg_referencia_da_mesma_empresa on public.recurring_entries;
create trigger trg_referencia_da_mesma_empresa
  before insert or update of organization_id, account_id, account_plan_id on public.recurring_entries
  for each row execute function public.fn_referencia_da_mesma_empresa(
    'account_id', 'financial_accounts', 'account_plan_id', 'account_plans');

do $$ begin
  perform public.fn_financeiro_amarrar_empresa();
end $$;

drop trigger if exists trg_lead_etapa_do_proprio_funil on public.crm_leads;
create trigger trg_lead_etapa_do_proprio_funil
  before insert or update of stage_id, pipeline_id, organization_id on public.crm_leads
  for each row execute function public.fn_lead_etapa_do_proprio_funil();

drop trigger if exists trg_mensagem_so_liga_a_propria_empresa on public.messages;
create trigger trg_mensagem_so_liga_a_propria_empresa
  before insert or update of conversation_id, contact_id, channel_session_id, organization_id on public.messages
  for each row execute function public.fn_mensagem_so_liga_a_propria_empresa();

drop trigger if exists trg_so_o_servidor_grava_entrada on public.messages;
create trigger trg_so_o_servidor_grava_entrada
  after insert on public.messages
  for each row when (new.direction = 'inbound')
  execute function public.fn_entrada_so_pelo_servidor();

-- A linha antiga de outra empresa fica, e a leitura pela conversa deixa de entregá-la.
drop policy if exists "messages_select" on public.messages;
create policy "messages_select" on public.messages
  for select using (
    public.fn_is_platform_admin()
    or exists (
      select 1 from public.conversations c
      where c.id = messages.conversation_id
        and c.organization_id = messages.organization_id
    )
  );

drop trigger if exists trg_identidade_do_instagram_so_pelo_servidor on public.channel_sessions;
create trigger trg_identidade_do_instagram_so_pelo_servidor
  before insert or update on public.channel_sessions
  for each row execute function public.fn_identidade_do_instagram_so_pelo_servidor();

drop trigger if exists trg_contato_anonimizado_remove_trechos_do_rag on public.contacts;
create trigger trg_contato_anonimizado_remove_trechos_do_rag
  after update of is_anonymized on public.contacts
  for each row
  when (new.is_anonymized = true and coalesce(old.is_anonymized, false) = false)
  execute function public.fn_contato_anonimizado_remove_trechos_do_rag();

-- Quem já estava anonimizado não passa mais pela virada.
delete from public.ai_chunks t
  using public.conversations v, public.contacts c
 where t.organization_id = v.organization_id
   and v.organization_id = c.organization_id
   and v.contact_id = c.id
   and c.is_anonymized
   and t.metadata ->> 'conversation_id' = v.id::text;
update public.conversations v
   set usable_for_rag = false, usable_for_rag_marked_at = null, usable_for_rag_marked_by = null
  from public.contacts c
 where v.organization_id = c.organization_id
   and v.contact_id = c.id
   and c.is_anonymized
   and v.usable_for_rag;
