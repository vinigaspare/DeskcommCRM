-- manifest: A sessão só emite os tipos de evento que as telas emitem, com o papel mínimo de cada um (lista de permissão no emit_event, os gatilhos de tabela seguem como estão), e deixa de gravar em cron_jobs, que passa a ser escrita só do servidor: a fila de follow-up continua visível a todo membro. Idempotente.
-- ---- trabalho do servidor só pelo servidor: lista de permissão do emit_event (migration 9959) ----
--
-- 1. `emit_event` tem grant para `authenticated`, e até aqui a régua da sessão
-- era uma lista de NEGAÇÃO (os tipos reservados) mais "ser membro". Qualquer
-- membro, inclusive quem só lê, emitia qualquer outro tipo, e o evento nascia
-- com a origem do atendimento carimbada como comando. Os consumidores (regras de
-- conversão, follow-up, automação, webhook de saída) tratam esse evento como
-- fato real.
--
-- A régua passa a ser uma lista de PERMISSÃO, dentro da função: cada tipo que
-- um emissor de sessão do código emite, com o papel mínimo de quem pode
-- emiti-lo (o papel da rota que o emite). Tipo fora da lista, ou papel abaixo
-- do mínimo, recusa com 42501 `session_event_not_allowed`. A lista de reservados
-- continua como estava: ela é o "nunca pela sessão".
--
-- Vale para quem chama com sessão (`auth.uid()` preenchido) FORA de gatilho de
-- tabela (`pg_trigger_depth() = 0`): a chamada direta pela REST, `fn_log_event`
-- pela REST, e as funções que a sessão chama e que emitem
-- (`fn_definir_cliente_pela_agenda` emite `contact.tag_added`). Gatilho de tabela
-- emite pelo fato que acabou de acontecer na linha, com tipo fixo no corpo, e
-- segue como estava (a reserva continua valendo para ele). O servidor, sem
-- sessão, não passa por esta lista.
--
-- A lista sai da varredura dos emissores de sessão do código, e quem a vigia é
-- `tests/unit/emit-event-lista-de-permissao.test.ts`: emissor novo pela sessão
-- com tipo fora da lista reprova o teste, em vez de virar 42501 em tela real.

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
       || jsonb_build_object('emitted_at', extract(epoch from now())))
  returning id into v_event_id;

  return v_event_id;
end $function$;
revoke execute on function public.emit_event(text, text, uuid, jsonb, jsonb, uuid) from public, anon;
grant execute on function public.emit_event(text, text, uuid, jsonb, jsonb, uuid) to authenticated, service_role;

notify pgrst, 'reload schema';
-- ---- fim: trabalho do servidor só pelo servidor, lista de permissão do emit_event (migration 9959) ----

-- ---- trabalho do servidor só pelo servidor: cron_jobs (migration 9959) ----
--
-- 2. `cron_jobs` nasceu com a policy genérica de isolamento (`for all`), então
-- qualquer membro gravava um agendamento com `job_kind` e `payload` livres, e o
-- agendador o copiava para a fila de turnos, que manda WhatsApp. Quem agenda é
-- o servidor: o motor de follow-up, o retorno pelo CRM e, desde esta migration,
-- a reativação do Radar, que grava pela chave de serviço com a organização da
-- sessão. A sessão segue LENDO a fila (a tela de Follow-ups e o Radar), como
-- hoje; gravar, alterar e apagar passam a ser do servidor.
drop policy if exists tenant_isolation_cron_jobs_all on public.cron_jobs;
drop policy if exists tenant_isolation_cron_jobs_select on public.cron_jobs;
create policy tenant_isolation_cron_jobs_select on public.cron_jobs for select
  using (organization_id in (select public.fn_user_org_ids()));
revoke insert, update, delete, truncate on table public.cron_jobs from authenticated, anon;

-- As travas do suporte e do segundo fator leem o privilégio de `authenticated`
-- de cada tabela: sem escrita, a tabela volta ao contrato só do servidor.
do $$ begin
  perform public.fn_aplicar_travas_de_suporte();
  perform public.fn_aplicar_mfa_provada();
end $$;

notify pgrst, 'reload schema';
-- ---- fim: trabalho do servidor só pelo servidor, cron_jobs (migration 9959) ----
