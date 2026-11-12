-- manifest: as filas de mensagens agendadas, esperas de automação e eventos passam a dar vez a cada empresa, e a emissão de eventos pela sessão ganha teto por minuto

-- ---- vez por empresa nas filas do servidor e teto de emissão da sessão (migration 9969) ----
--
-- 1. As rodadas de mensagens agendadas (20 por minuto) e de esperas de
-- automação (30 por minuto) pegavam as vencidas da instalação inteira só pela
-- hora, e o dreno de eventos (50 por tique) e o despacho da IA pegavam os
-- pendentes só pela data de criação. Uma empresa com muitas linhas vencidas
-- ocupava o lote inteiro e as outras esperavam atrás dela. As três funções
-- abaixo devolvem o lote na ordem "primeira de cada empresa, depois a segunda
-- de cada empresa...", e dentro da mesma empresa a ordem continua a de antes
-- (hora e id). Com uma empresa só, o lote é o mesmo de antes. Só o servidor
-- as chama (`service_role`); a sessão não tem EXECUTE.
--
-- As duas primeiras são plpgsql porque as tabelas que elas leem nascem mais
-- abaixo no baseline, depois deste bloco (que precisa ficar antes da VARREDURA
-- anon): o corpo de plpgsql só resolve a tabela quando roda.
--
-- 2. `emit_event` (partindo da definição da 9959, com a lista de permissão
-- inteira) ganha um teto para quem emite pela sessão: acima de 1.000 eventos da
-- sessão ainda pendentes, criados no último minuto, recusa com 42501
-- `session_event_rate`. O evento emitido pela sessão leva a marca
-- `metadata.emitido_pela_sessao`, que é o que a contagem lê.

create or replace function public.fn_lote_justo_de_agendadas(
  p_agora timestamptz,
  p_presa_desde timestamptz,
  p_limite integer
) returns table(id uuid)
language plpgsql
stable
security definer
set search_path = public
as $fn$
begin
  return query
  select x.id
    from (
      select s.id, s.send_at,
             row_number() over (partition by s.organization_id order by s.send_at, s.id) as vez
        from public.scheduled_messages s
       where s.send_at <= p_agora
         and (s.status = 'pending' or (s.status = 'sending' and s.sending_at < p_presa_desde))
    ) x
   order by x.vez, x.send_at, x.id
   limit greatest(coalesce(p_limite, 1), 1);
end
$fn$;
revoke execute on function public.fn_lote_justo_de_agendadas(timestamptz, timestamptz, integer) from public, anon, authenticated;
grant execute on function public.fn_lote_justo_de_agendadas(timestamptz, timestamptz, integer) to service_role;

create or replace function public.fn_lote_justo_de_esperas(
  p_agora timestamptz,
  p_presa_desde timestamptz,
  p_limite integer
) returns table(id uuid)
language plpgsql
stable
security definer
set search_path = public
as $fn$
begin
  return query
  select x.id
    from (
      select w.id, w.retomar_em,
             row_number() over (partition by w.organization_id order by w.retomar_em, w.id) as vez
        from public.automation_rule_waits w
       where w.retomar_em <= p_agora
         and (w.status = 'pendente' or (w.status = 'retomando' and w.retomando_em < p_presa_desde))
    ) x
   order by x.vez, x.retomar_em, x.id
   limit greatest(coalesce(p_limite, 1), 1);
end
$fn$;
revoke execute on function public.fn_lote_justo_de_esperas(timestamptz, timestamptz, integer) from public, anon, authenticated;
grant execute on function public.fn_lote_justo_de_esperas(timestamptz, timestamptz, integer) to service_role;

-- Uma leitura por empresa, cada uma pelo índice `event_log_pending_idx`
-- (organization_id, created_at where status = 'pending') e cortada no próprio
-- limite: uma empresa com fila enorme custa o mesmo que uma com fila curta.
create or replace function public.fn_lote_justo_de_eventos(
  p_tipos text[],
  p_agora timestamptz,
  p_limite integer
) returns table(id uuid)
language sql
stable
security definer
set search_path = public
as $fn$
  select c.id
    from (
      select e.id, e.created_at,
             row_number() over (partition by e.organization_id order by e.created_at, e.id) as vez
        from public.organizations o
       cross join lateral (
         select ev.id, ev.organization_id, ev.created_at
           from public.event_log ev
          where ev.organization_id = o.id
            and ev.status = 'pending'
            and ev.event_type = any(p_tipos)
            and (ev.next_attempt_at is null or ev.next_attempt_at <= p_agora)
          order by ev.created_at, ev.id
          limit greatest(coalesce(p_limite, 1), 1)
       ) e
    ) c
   order by c.vez, c.created_at, c.id
   limit greatest(coalesce(p_limite, 1), 1);
$fn$;
revoke execute on function public.fn_lote_justo_de_eventos(text[], timestamptz, integer) from public, anon, authenticated;
grant execute on function public.fn_lote_justo_de_eventos(text[], timestamptz, integer) to service_role;

CREATE OR REPLACE FUNCTION public.emit_event(p_event_type text, p_entity_kind text, p_entity_id uuid, p_payload jsonb DEFAULT '{}'::jsonb, p_metadata jsonb DEFAULT '{}'::jsonb, p_organization_id uuid DEFAULT NULL::uuid)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_org_id uuid;
  v_event_id uuid;
  v_contact uuid;
  v_origin jsonb;
  v_papel_minimo text;
  v_pela_sessao boolean := false;
begin
  -- Quem tem o segundo fator e não o provou nesta sessão não grava por aqui, como já
  -- não grava pela REST: a mesma pergunta da policy restritiva `mfa_provada`.
  if auth.uid() is not null and not public.fn_sessao_alcanca_dados() then
    raise exception 'mfa_required' using errcode = '42501';
  end if;
  -- message.received nasce somente do INSERT inbound interno. Um chamador
  -- público não pode reapresentar uma mensagem existente como evento novo.
  -- `ai.case_opened`/`ai.case_closed` entram pela mesma razão (0279): o caso é
  -- do motor, e um evento de caso forjado por login move o funil e acorda o
  -- agente em nome de uma decisão que ninguém tomou.
  -- `contact.birthday` entra pela 0551: só o cron (`contact-birthdays`, sem
  -- sessão) o emite, e a partir desta migration ele alcança a origem e manda
  -- WhatsApp de verdade — forjado por login, seria envio em nome de um
  -- aniversário que ninguém fez.
  -- `contact.phone_added` entra pela 0670, pela mesma razão do aniversário:
  -- quem o emite é o servidor (o PATCH de contatos, com a chave de serviço,
  -- depois de gravar o número), e ele alcança a origem e manda WhatsApp.
  -- `lead.date_field_due` entra pela 0743, como o aniversário: quem o emite é
  -- só o cron `lead-date-field-due` (sem sessão), e a partir dela ele alcança a
  -- origem e manda WhatsApp.
  -- Revogação do turno é fato da tomada nativa, nunca um pedido do login.
  if auth.uid() is not null and p_event_type in (
    'message.received','appointment.outcome_confirmed',
    'ai.case_opened','ai.case_closed','contact.birthday','contact.phone_added',
    'lead.date_field_due','conversation.autonomous_turn_revoked',
    -- Nautilus (9915): os gatilhos do Instagram nascem só do webhook assinado
    -- da Meta; forjados por login, disparariam resposta pública e DM.
    'instagram.comment_received','instagram.dm_received','instagram.button_clicked',
    -- Nautilus (9922): o pedido da automação vira evento para a conta de mídia
    -- da empresa; forjado por login, mandaria conversão que não aconteceu.
    'ad_event_rule.requested','ad_event_rule.first_reply'
  ) then
    raise exception 'reserved_message_received' using errcode='42501';
  end if;
  -- Desfecho e responsável do negócio só nascem do gatilho de `crm_leads`
  -- (`fn_emit_event_on_lead_change`), quando a linha muda de fato. Nenhum
  -- emissor do app os pede por RPC; os consumidores produzem efeito real
  -- (push, webhook de saída, conversão de anúncio).
  if auth.uid() is not null
     and p_event_type in ('lead.won','lead.lost','lead.reopened','lead.assigned')
     and coalesce(current_setting('deskcomm.desfecho_pelo_negocio', true), '') <> 'on' then
    raise exception 'reserved_message_received' using errcode='42501';
  end if;
  -- Estes campos autorizam efeitos operacionais; não são payload público.
  if auth.uid() is not null and (
    coalesce(p_payload,'{}'::jsonb) ?| array['service_origin','service_boundary']
    or coalesce(p_metadata,'{}'::jsonb) ?| array['service_origin','service_boundary']
  ) then raise exception 'reserved_service_origin' using errcode='42501'; end if;
  v_org_id := coalesce(p_organization_id, (public.fn_support_context()->>'organization_id')::uuid);
  if v_org_id is null then
    select organization_id into v_org_id
      from public.user_organizations
      where user_id = auth.uid() and revoked_at is null
      limit 1;
  end if;
  if v_org_id is null then
    raise exception 'emit_event: organization_id obrigatorio';
  end if;

  if auth.uid() is not null
     and not public.fn_role_at_least(v_org_id, 'viewer') then
    raise exception 'caller_not_authorized_for_org'
      using hint = 'emit_event: caller must be an active member of the organization';
  end if;

  if not public.fn_support_write_allowed(v_org_id) then raise exception 'support_readonly' using errcode='42501'; end if;

  -- LISTA DE PERMISSÃO DA SESSÃO (migration 9959). Cada tipo com o papel mínimo
  -- da rota que o emite pela sessão. Gatilho de tabela fica de fora: ele emite
  -- o fato que acabou de acontecer na linha, com tipo fixo no corpo.
  if auth.uid() is not null and pg_trigger_depth() = 0 then
    select m.papel into v_papel_minimo
      from (values
        -- Configurações › Perfil (updateProfile, sessão de qualquer membro).
        ('user.profile_updated',      'viewer'),
        -- Contatos: criar, editar, apagar e importar CSV (agent).
        ('contact.created',           'agent'),
        ('contact.updated',           'agent'),
        ('contact.deleted',           'agent'),
        -- Conversas: assumir e transferir (agent).
        ('conversation.claimed',      'agent'),
        ('conversation.transferred',  'agent'),
        -- Negócios: editar, mover pelo quadro e ações em lote (agent; atribuir
        -- em lote é de manager, como a rota).
        ('lead.updated',              'agent'),
        ('lead.stage_changed',        'agent'),
        ('lead.bulk_moved',           'agent'),
        ('lead.bulk_tagged',          'agent'),
        ('lead.bulk_deleted',         'agent'),
        ('lead.bulk_assigned',        'manager'),
        -- Mensagem enviada pela tela (agent).
        ('message.sent',              'agent'),
        -- Agenda: os gatilhos de `gatilhoDaTransicao` (agent).
        ('appointment.created',       'agent'),
        ('appointment.confirmed',     'agent'),
        ('appointment.rescheduled',   'agent'),
        ('appointment.cancelled',     'agent'),
        ('appointment.completed',     'agent'),
        ('appointment.no_show',       'agent'),
        -- Devolver a conversa à IA (agent).
        ('ai.handoff_resolved',       'agent'),
        -- Aviso de rastro perdido na timeline do negócio (agent).
        ('crm.activity_write_failed', 'agent'),
        -- "Cliente pela agenda" (`fn_definir_cliente_pela_agenda`, admin).
        ('contact.tag_added',         'admin'),
        -- Anonimizar pelo botão (admin).
        ('contact.anonymized',        'admin')
      ) as m(tipo, papel)
     where m.tipo = p_event_type;
    if v_papel_minimo is null then
      raise exception 'session_event_not_allowed' using errcode = '42501',
        hint = 'emit_event: este tipo de evento não é emitido pela sessão';
    end if;
    if not public.fn_role_at_least(v_org_id, v_papel_minimo) then
      raise exception 'session_event_not_allowed' using errcode = '42501',
        hint = 'emit_event: o papel de quem chama está abaixo do mínimo deste tipo';
    end if;
    -- TETO DE EMISSÃO PELA SESSÃO (migration 9969). Quem emite pela sessão não
    -- enche a fila de eventos da empresa sem limite: acima de 1.000 eventos da
    -- sessão ainda pendentes, criados no último minuto, a emissão recusa. O
    -- teto fica muito acima do uso da tela: as ações em lote emitem um evento
    -- por lote, e os eventos de registro (contato criado na importação, perfil,
    -- mensagem enviada) nascem `done` e nem entram na conta. A contagem só olha
    -- eventos marcados como da sessão, então o que o servidor emite não tira a
    -- vez de ninguém na tela. Quem a serve é `event_log_pending_idx`.
    if (select count(*) from (
          select 1 from public.event_log e
           where e.organization_id = v_org_id
             and e.status = 'pending'
             and e.created_at > now() - interval '1 minute'
             and e.metadata ? 'emitido_pela_sessao'
           limit 1000) recentes) >= 1000 then
      raise exception 'session_event_rate' using errcode = '42501',
        hint = 'emit_event: a sessão emitiu eventos demais no último minuto; tente de novo em instantes';
    end if;
    v_pela_sessao := true;
  end if;

  -- A ORIGEM E RESERVADA AO SERVIDOR — ENTAO O SERVIDOR TEM DE ESCREVE-LA.
  --
  -- O bloco acima recusa `service_origin` vindo de chamador autenticado (42501,
  -- e com razao: e o campo que AUTORIZA efeito operacional, nao payload
  -- publico). So que ninguem o escrevia no lugar dele. Efeito medido: quem move
  -- o negocio pela IA carimba a origem no servidor (`agent-stage-sync`,
  -- `appointment-stage-move`, `handoff-stage-move`) e o follow-up nasce; quem
  -- move PELO QUADRO — o operador, pela rota HTTP autenticada — emitia um
  -- evento SEM origem, `fn_service_event_origin` caia no `service_stale` final
  -- (40001), `serviceForEvent` engolia como `stale_origin` e o follow-up nunca
  -- nascia. Sem erro em lugar nenhum: o gatilho de etapa era inalcancavel pelo
  -- caminho que o produto oferece na tela.
  --
  -- O retrato e tirado AQUI, no instante da emissao, que e exatamente a
  -- semantica de procedencia que a 0223 quer: "quando este evento nasceu, o
  -- atendimento estava assim". A resolucao do contato vem da mesma tabela de
  -- `fn_service_event_contact` — se ela nao souber resolver o tipo, nao ha o que
  -- carimbar e o evento segue sem origem, como antes. Pela sessao, so chega
  -- aqui tipo da lista de permissao acima, emitido por papel suficiente.
  if not (coalesce(p_payload,'{}'::jsonb) ? 'service_origin')
     and not (coalesce(p_metadata,'{}'::jsonb) ? 'service_origin') then
    select f.contact_id into v_contact
      from public.fn_service_event_contact(v_org_id, p_event_type, p_entity_kind, p_entity_id) f;
    if v_contact is not null
       and exists(select 1 from public.contacts
                   where organization_id=v_org_id and id=v_contact
                     and not is_anonymized and is_merged_into is null) then
      v_origin := jsonb_build_object('kind','command',
        'observed', public.fn_service_observe_command(v_org_id, v_contact));
    end if;
  end if;

  insert into public.event_log
    (organization_id, event_type, entity_kind, entity_id, payload, metadata)
  values
    (v_org_id, p_event_type, p_entity_kind, p_entity_id,
     coalesce(p_payload, '{}'::jsonb)
       || case when v_origin is null then '{}'::jsonb else jsonb_build_object('service_origin', v_origin) end,
     coalesce(p_metadata, '{}'::jsonb)
       || jsonb_build_object('emitted_at', extract(epoch from now()))
       || case when v_pela_sessao then jsonb_build_object('emitido_pela_sessao', true) else '{}'::jsonb end)
  returning id into v_event_id;

  return v_event_id;
end $function$;
revoke execute on function public.emit_event(text, text, uuid, jsonb, jsonb, uuid) from public, anon;
grant execute on function public.emit_event(text, text, uuid, jsonb, jsonb, uuid) to authenticated, service_role;

notify pgrst, 'reload schema';
-- ---- fim: vez por empresa nas filas do servidor e teto de emissão da sessão (migration 9969) ----
