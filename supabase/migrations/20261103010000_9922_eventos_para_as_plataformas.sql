-- manifest: **Nautilus (Bloco 5 telas do pós-virada): eventos para as plataformas.** `ad_event_rules` junta numa tabela só as regras "quando isto acontece no CRM, mande este evento para a Meta, o Google ou o TikTok": gatilho (negócio novo, primeira resposta, etapa, agendamento marcado, compareceu, ganho, perdido, etiqueta, automação), evento padrão ou com nome próprio por plataforma, valor (nenhum, fixo ou o do negócio) e liga/desliga por regra e por plataforma. As regras de etapa da Meta (0524) e do Google (0436) migram para ela com a MESMA chave do livro-razão, para nada já enviado sair de novo; as tabelas antigas ficam paradas. O livro-razão ganha `platform_event` (o nome no fio fora da Meta) e o reenvio passa a aceitar `Regra:<uuid>`. Tabela só de servidor. Idempotente.

create table if not exists public.ad_event_rules (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  name text not null,
  trigger text not null,
  stage_id uuid references public.crm_stages(id) on delete cascade,
  tag text,
  -- A chave do livro-razão (`ad_conversion_dispatches.event_name`). Regra nova
  -- é `Regra:<id>`; a migrada guarda a chave antiga (`MetaEtapa:`, `Etapa:`,
  -- `QualifiedLead`), senão o negócio que já foi enviado sairia de novo.
  event_name text not null,
  channel text not null default 'todos',
  value_mode text not null default 'nenhum',
  value_cents bigint,
  currency text not null default 'BRL',
  meta_enabled boolean not null default false,
  meta_event text,
  google_enabled boolean not null default false,
  google_action_id text,
  google_action_label text,
  tiktok_enabled boolean not null default false,
  tiktok_event text,
  enabled boolean not null default true,
  configured_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  updated_by uuid,
  constraint ad_event_rules_trigger_check check (trigger in (
    'novo_negocio', 'primeira_resposta', 'etapa', 'agendamento_marcado',
    'compareceu', 'ganho', 'perdido', 'etiqueta', 'automacao'
  )),
  constraint ad_event_rules_etapa_exige_etapa check (trigger <> 'etapa' or stage_id is not null),
  constraint ad_event_rules_etiqueta_exige_etiqueta
    check (trigger <> 'etiqueta' or char_length(btrim(coalesce(tag, ''))) between 1 and 100),
  constraint ad_event_rules_nome_curto check (char_length(btrim(name)) between 1 and 100),
  constraint ad_event_rules_chave_do_livro check (
    event_name ~ '^(Regra|MetaEtapa|Etapa):[0-9a-f-]{36}$' or event_name = 'QualifiedLead'
  ),
  constraint ad_event_rules_canal_check check (channel in ('todos', 'whatsapp', 'outros')),
  constraint ad_event_rules_valor_check check (value_mode in ('nenhum', 'fixo', 'negocio')),
  constraint ad_event_rules_valor_fixo
    check (value_mode <> 'fixo' or (value_cents is not null and value_cents > 0)),
  constraint ad_event_rules_moeda check (currency ~ '^[A-Z]{3}$'),
  constraint ad_event_rules_evento_meta
    check (meta_event is null or meta_event ~ '^[A-Za-z][A-Za-z0-9_]{0,49}$'),
  constraint ad_event_rules_evento_tiktok
    check (tiktok_event is null or tiktok_event ~ '^[A-Za-z][A-Za-z0-9_]{0,49}$'),
  constraint ad_event_rules_acao_google
    check (google_action_id is null or google_action_id ~ '^[0-9]{1,32}$'),
  constraint ad_event_rules_meta_ligada check (not meta_enabled or meta_event is not null),
  constraint ad_event_rules_google_ligado check (not google_enabled or google_action_id is not null),
  constraint ad_event_rules_tiktok_ligado check (not tiktok_enabled or tiktok_event is not null)
);

comment on table public.ad_event_rules is
  'Nautilus (9922, Bloco 5 telas): quando isto acontece no CRM, mande este evento para cada plataforma ligada. event_name é a chave do livro-razão ad_conversion_dispatches. Só servidor: RLS sem policy e grants revogados de anon/authenticated.';

create unique index if not exists ad_event_rules_chave_uk
  on public.ad_event_rules (organization_id, event_name);
create index if not exists ad_event_rules_gatilho_idx
  on public.ad_event_rules (organization_id, trigger) where enabled;

alter table public.ad_event_rules enable row level security;
revoke all on table public.ad_event_rules from anon, authenticated, service_role;
grant select, insert, update, delete on table public.ad_event_rules to service_role;

drop trigger if exists trg_ad_event_rules_updated_at on public.ad_event_rules;
create trigger trg_ad_event_rules_updated_at
  before update on public.ad_event_rules
  for each row execute function public.fn_set_updated_at();

-- As regras de etapa de hoje migram, com a chave do livro-razão de cada uma.
-- Etapa apagada fica de fora (a regra antiga já não disparava). `on conflict do
-- nothing` torna a cópia reaplicável, e uma regra já editada na tela nova não é
-- sobrescrita pela antiga.
insert into public.ad_event_rules
  (organization_id, name, trigger, stage_id, event_name, meta_enabled, meta_event,
   enabled, configured_at, updated_by)
select r.organization_id, left(s.name, 100), 'etapa', r.stage_id, r.event_name, true, r.meta_event,
       r.enabled, r.configured_at, r.updated_by
  from public.meta_ads_conversion_rules r
  join public.crm_stages s on s.id = r.stage_id and s.organization_id = r.organization_id
on conflict (organization_id, event_name) do nothing;

insert into public.ad_event_rules
  (organization_id, name, trigger, stage_id, event_name, channel, google_enabled,
   google_action_id, google_action_label, enabled, configured_at, updated_by)
select r.organization_id, left(r.label, 100), 'etapa', r.stage_id, r.event_name, r.channel, true,
       r.google_action_id, r.label, r.enabled, r.configured_at, r.updated_by
  from public.google_ads_conversion_rules r
  join public.crm_stages s on s.id = r.stage_id and s.organization_id = r.organization_id
on conflict (organization_id, event_name) do nothing;

comment on table public.meta_ads_conversion_rules is
  'PARADA desde a 9922 (Nautilus): as regras moram em ad_event_rules. Fica para histórico e para a cópia da 9922 ser reaplicável.';
comment on table public.google_ads_conversion_rules is
  'PARADA desde a 9922 (Nautilus): as regras moram em ad_event_rules. Fica para histórico e para a cópia da 9922 ser reaplicável.';

-- Nautilus 5.7: o TikTok entra nas conexões de conversão, no mesmo molde da
-- Meta (código do pixel em dataset_id, token cifrado, código de teste).
alter table public.ad_platform_connections
  drop constraint if exists ad_platform_connections_platform_conhecida;
alter table public.ad_platform_connections
  add constraint ad_platform_connections_platform_conhecida
  check (platform in ('meta_ads', 'google_ads', 'tiktok_ads'));

-- O nome do evento no fio quando ele não é da Meta (TikTok). Retrato do
-- primeiro envio, como `meta_event_name`: mudar a regra não rebatiza envio.
alter table public.ad_conversion_dispatches add column if not exists platform_event text;

-- Os identificadores que foram no evento (telefone, e-mail, clique...), SEM os
-- valores: é o que a saúde do envio mostra como qualidade do casamento.
alter table public.ad_conversion_dispatches add column if not exists match_keys text[];

-- O reenvio pela tela passa a aceitar a regra nova. O retrato exigido é o
-- mesmo das etapas: quando aconteceu e com que nome saiu.
create or replace function public.fn_solicitar_reenvio_conversao(p_org uuid, p_lead uuid, p_event text)
returns boolean language plpgsql set search_path = public as $$
declare v_linha public.ad_conversion_dispatches%rowtype;
begin
  if p_event is null or not (
    p_event in ('Purchase', 'QualifiedLead', 'LeadSubmitted')
    or p_event ~ '^Etapa:[0-9a-f-]{36}$'
    or p_event ~ '^MetaEtapa:[0-9a-f-]{36}$'
    or p_event ~ '^Regra:[0-9a-f-]{36}$'
  ) then
    return false;
  end if;
  select * into v_linha from public.ad_conversion_dispatches
    where organization_id = p_org and lead_id = p_lead and event_name = p_event for update;
  if not found or v_linha.status = 'sent' then return false; end if;
  if p_event = 'LeadSubmitted' then
    if v_linha.platform <> 'meta_ads' or v_linha.event_occurred_at is null
       or v_linha.event_id is distinct from p_lead::text || ':LeadSubmitted'
       or v_linha.meta_event_name is distinct from 'LeadSubmitted'
       or (v_linha.claim_token is not null and v_linha.claimed_until > now())
       then return false; end if;
  elsif p_event ~ '^Regra:' then
    if v_linha.event_occurred_at is null or coalesce(
         v_linha.meta_event_name, v_linha.google_action_id, v_linha.platform_event) is null
      then return false; end if;
  elsif p_event ~ '^MetaEtapa:' then
    if v_linha.event_occurred_at is null or v_linha.meta_event_name is null then return false; end if;
  elsif p_event <> 'Purchase' and (v_linha.event_occurred_at is null or v_linha.google_action_id is null) then
    return false;
  end if;
  if p_event = 'Purchase' and v_linha.remote_request_id is null and not exists (
    select 1 from public.crm_leads where id = p_lead and organization_id = p_org and status = 'won'
  ) then return false; end if;
  if exists (select 1 from public.event_log where organization_id = p_org and entity_id = p_lead
    and event_type = 'ad_conversion.retry_requested' and status in ('pending', 'processing')
    and coalesce(payload->>'event_name', 'Purchase') = p_event) then return false; end if;
  perform public.emit_event('ad_conversion.retry_requested', 'crm_lead', p_lead,
    jsonb_build_object('event_name', p_event), '{}'::jsonb, p_org);
  update public.ad_conversion_dispatches set reason = 'reprocessamento_solicitado', attempted_at = now()
    where id = v_linha.id and organization_id = p_org;
  return true;
end;
$$;
revoke execute on function public.fn_solicitar_reenvio_conversao(uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.fn_solicitar_reenvio_conversao(uuid, uuid, text) to service_role;

-- Nautilus (5.10): a Central de avisos ganha `conversao_alerta`, um aviso
-- aberto por empresa quando o token de uma plataforma cai ou a taxa de recusa
-- sobe; ele se resolve sozinho quando o envio volta ao normal. A lista é a da
-- 9917 (que já trazia os dois kinds de proposta que o baseline esquecia) mais
-- este: nunca mais estreita que a anterior, para nenhuma linha existente
-- quebrar a constraint.
alter table public.agent_inbox_items
  drop constraint if exists agent_inbox_items_kind_check;

alter table public.agent_inbox_items
  add constraint agent_inbox_items_kind_check check (kind in (
    'appointment_outcome_required',
    'appointment_recovery_review',
    'qr_rescan',
    'routing_unassigned',
    'job_dead',
    'event_dead',
    'budget_exceeded',
    'handoff',
    'promotion_review',
    'judge_unaligned',
    'followup_dead',
    'snooze_expired',
    'next_action_ambiguous',
    'risk_backlog_seeded',
    'reactivation_expired',
    'capabilities_missing',
    'message_send_stuck',
    'midia_nao_lida',
    'channel_template_review',
    'channel_number_alert',
    'promise_unfulfilled',
    'contact_proposal_expired',
    'budget_warning',
    'conhecimento_nao_indexado',
    'voice_call_missed',
    'case_stale',
    'aviso_de_caso_nao_entregue',
    'followup_sem_agente',
    'canal_mudo_sem_numero',
    'proposal_expired_notice',
    'proposal_acceptance_rate_drop',
    'proposal_promised_not_created',
    'proposta_travada',
    'proposta_pronta_para_revisao',
    'org_reativada',
    'jev_pedido_de_humano',
    'jev_parar_de_receber',
    'canal_pausado',
    'cobranca',
    'email_de_login_trocado',
    'task_due',
    'task_overdue',
    'instagram_alerta',
    -- Nautilus (9922): o envio de eventos para as plataformas precisa de atenção.
    'conversao_alerta',
    'other'
  ));

create unique index if not exists agent_inbox_conversao_alerta_aberto_unico
  on public.agent_inbox_items (organization_id, kind)
  where status = 'open' and kind = 'conversao_alerta';

-- O pedido da automação ("Mandar evento para as plataformas") só nasce do
-- servidor: a mesma reserva de `lead.won` e dos gatilhos do Instagram. Cópia
-- da última definição (9918) com uma linha a mais.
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
begin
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
  -- carimbar e o evento segue sem origem, como antes.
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
grant  execute on function public.emit_event(text, text, uuid, jsonb, jsonb, uuid) to authenticated, service_role;

notify pgrst, 'reload schema';
