-- manifest: O banco passa a cobrar na leitura o papel e a visibilidade que as rotas e as telas já prometiam: caso, aviso pessoal, resumo da IA, trecho do cliente, transcrição de ligação, automação, corpo cru de webhook, hash de exclusão, proposta e sugestão de retomada. Sem isto a REST, que fala direto com o JWT da sessão, entregava o que a tela escondia.
--
-- O que é copiado de uma conversa segue a conversa, e o que pertence a um negócio
-- segue o negócio. A pergunta vai a `conversations` e a `crm_leads` pela própria
-- RLS delas, para que o recorte tenha um dono só: participante, modo de visibilidade
-- e papel ficam decididos num lugar.

-- Caso e eventos do caso: o snapshot traz o nome e as últimas falas do cliente.
drop policy if exists tenant_isolation_agent_cases_select on public.agent_cases;
create policy tenant_isolation_agent_cases_select on public.agent_cases for select to authenticated
  using (
    organization_id in (select public.fn_user_org_ids())
    and exists (select 1 from public.conversations c
                 where c.organization_id = agent_cases.organization_id
                   and c.id = agent_cases.conversation_id)
  );
drop policy if exists tenant_isolation_agent_case_events_select on public.agent_case_events;
create policy tenant_isolation_agent_case_events_select on public.agent_case_events for select to authenticated
  using (
    organization_id in (select public.fn_user_org_ids())
    and exists (select 1 from public.agent_cases ac
                 where ac.organization_id = agent_case_events.organization_id
                   and ac.id = agent_case_events.case_id)
  );

-- Aviso da Central: o que tem destinatário é só daquela pessoa, em toda operação.
-- Escrever pede `agent`, o piso da Central. Ler o aviso da empresa segue por membro
-- porque a tela inicial o mostra a todo papel.
drop policy if exists tenant_isolation_agent_inbox_items_all on public.agent_inbox_items;
drop policy if exists tenant_isolation_agent_inbox_items_select on public.agent_inbox_items;
drop policy if exists tenant_isolation_agent_inbox_items_insert on public.agent_inbox_items;
drop policy if exists tenant_isolation_agent_inbox_items_update on public.agent_inbox_items;
drop policy if exists tenant_isolation_agent_inbox_items_delete on public.agent_inbox_items;
create policy tenant_isolation_agent_inbox_items_select on public.agent_inbox_items for select
  using (
    organization_id in (select public.fn_user_org_ids())
    and (para_user_id is null or para_user_id = auth.uid())
  );
create policy tenant_isolation_agent_inbox_items_insert on public.agent_inbox_items for insert
  with check (
    organization_id in (select public.fn_user_org_ids())
    and public.fn_role_at_least(organization_id, 'agent')
    and (para_user_id is null or para_user_id = auth.uid())
  );
create policy tenant_isolation_agent_inbox_items_update on public.agent_inbox_items for update
  using (
    organization_id in (select public.fn_user_org_ids())
    and public.fn_role_at_least(organization_id, 'agent')
    and (para_user_id is null or para_user_id = auth.uid())
  )
  with check (
    organization_id in (select public.fn_user_org_ids())
    and public.fn_role_at_least(organization_id, 'agent')
    and (para_user_id is null or para_user_id = auth.uid())
  );
create policy tenant_isolation_agent_inbox_items_delete on public.agent_inbox_items for delete
  using (
    organization_id in (select public.fn_user_org_ids())
    and public.fn_role_at_least(organization_id, 'agent')
    and (para_user_id is null or para_user_id = auth.uid())
  );

-- Resumo da IA: segue a conversa de origem. Linha sem conversa (a retomada grava
-- assim) segue qualquer conversa daquele contato que a pessoa enxergue. A sessão só
-- acrescenta, na retomada; alterar e apagar são do servidor.
drop policy if exists tenant_isolation_lead_checkpoints_all on public.lead_checkpoints;
drop policy if exists tenant_isolation_lead_checkpoints_read on public.lead_checkpoints;
drop policy if exists tenant_isolation_lead_checkpoints_write on public.lead_checkpoints;
drop policy if exists tenant_isolation_lead_checkpoints_insert on public.lead_checkpoints;
create policy tenant_isolation_lead_checkpoints_read on public.lead_checkpoints for select
  using (
    organization_id in (select public.fn_user_org_ids())
    and exists (select 1 from public.conversations c
                 where c.organization_id = lead_checkpoints.organization_id
                   and (c.id = lead_checkpoints.conversation_id
                        or (lead_checkpoints.conversation_id is null and c.contact_id = lead_checkpoints.contact_id)))
  );
create policy tenant_isolation_lead_checkpoints_insert on public.lead_checkpoints for insert
  with check (
    organization_id in (select public.fn_user_org_ids())
    and public.fn_role_at_least(organization_id, 'agent')
    and exists (select 1 from public.conversations c
                 where c.organization_id = lead_checkpoints.organization_id
                   and (c.id = lead_checkpoints.conversation_id
                        or (lead_checkpoints.conversation_id is null and c.contact_id = lead_checkpoints.contact_id)))
  );
revoke update, delete, truncate on table public.lead_checkpoints from authenticated, anon;

-- Proposta de dado: o trecho é o que o cliente escreveu. Quem lê a empresa inteira lê
-- tudo; os demais, só o que veio de conversa que enxergam. Linha sem conversa de
-- origem segue qualquer conversa daquele contato que a pessoa enxergue.
drop policy if exists tenant_isolation_contact_field_proposals_all on public.contact_field_proposals;
drop policy if exists tenant_isolation_contact_field_proposals_select on public.contact_field_proposals;
drop policy if exists tenant_isolation_contact_field_proposals_insert on public.contact_field_proposals;
drop policy if exists tenant_isolation_contact_field_proposals_update on public.contact_field_proposals;
drop policy if exists tenant_isolation_contact_field_proposals_delete on public.contact_field_proposals;
create policy tenant_isolation_contact_field_proposals_select on public.contact_field_proposals for select
  using (
    organization_id in (select public.fn_user_org_ids())
    and (
      organization_id in (select s.organization_id from public.fn_conversation_scope() s where s.org_wide_read)
      or exists (select 1 from public.conversations c
                  where c.organization_id = contact_field_proposals.organization_id
                    and (c.id = contact_field_proposals.conversation_id
                         or (contact_field_proposals.conversation_id is null and c.contact_id = contact_field_proposals.contact_id)))
    )
  );
create policy tenant_isolation_contact_field_proposals_insert on public.contact_field_proposals for insert
  with check (
    organization_id in (select public.fn_user_org_ids())
    and public.fn_role_at_least(organization_id, 'agent')
  );
create policy tenant_isolation_contact_field_proposals_update on public.contact_field_proposals for update
  using (
    organization_id in (select public.fn_user_org_ids())
    and public.fn_role_at_least(organization_id, 'agent')
    and (
      organization_id in (select s.organization_id from public.fn_conversation_scope() s where s.org_wide_read)
      or exists (select 1 from public.conversations c
                  where c.organization_id = contact_field_proposals.organization_id
                    and (c.id = contact_field_proposals.conversation_id
                         or (contact_field_proposals.conversation_id is null and c.contact_id = contact_field_proposals.contact_id)))
    )
  )
  with check (
    organization_id in (select public.fn_user_org_ids())
    and public.fn_role_at_least(organization_id, 'agent')
  );
create policy tenant_isolation_contact_field_proposals_delete on public.contact_field_proposals for delete
  using (
    organization_id in (select public.fn_user_org_ids())
    and public.fn_role_at_least(organization_id, 'manager')
  );

-- Ligação: a transcrição e o resumo moram na linha SIP, e a rota que os entrega pede
-- gerente. A ligação do WhatsApp segue por empresa porque o aviso de chamada entrando
-- depende dela no tempo real, e ela não traz transcrição. A policy `for all` também
-- concedia leitura, então a escrita vira por comando. Apagar segue fora da sessão.
drop policy if exists tenant_isolation_voice_calls_all on public.voice_calls;
drop policy if exists voice_calls_select on public.voice_calls;
drop policy if exists voice_calls_write on public.voice_calls;
drop policy if exists voice_calls_insert on public.voice_calls;
drop policy if exists voice_calls_update on public.voice_calls;
create policy voice_calls_select on public.voice_calls for select
  using (
    organization_id in (select public.fn_user_org_ids())
    and (provider = 'wacalls' or public.fn_role_at_least(organization_id, 'manager'))
  );
create policy voice_calls_insert on public.voice_calls for insert
  with check (
    organization_id in (select public.fn_user_org_ids())
    and public.fn_role_at_least(organization_id, 'agent')
  );
create policy voice_calls_update on public.voice_calls for update
  using (
    organization_id in (select public.fn_user_org_ids())
    and public.fn_role_at_least(organization_id, 'agent')
  )
  with check (
    organization_id in (select public.fn_user_org_ids())
    and public.fn_role_at_least(organization_id, 'agent')
  );

-- Automação: as ações guardam endereço de integração e segredo cifrado. Ler é de
-- gerente, como a rota.
drop policy if exists "automation_rules_select" on public.automation_rules;
create policy "automation_rules_select" on public.automation_rules for select
  using (
    ((organization_id in (select public.fn_user_org_ids()))
      and public.fn_role_at_least(organization_id, 'manager'))
    or public.fn_is_platform_admin()
  );

-- Corpo cru de webhook: é de gerente, como a rota de eventos. Gerente já lê todas as
-- conversas, então o recorte do atendente deixa de ser contornado por aqui.
drop policy if exists "webhook_events_log_tenant_read" on public.webhook_events_log;
create policy "webhook_events_log_tenant_read" on public.webhook_events_log for select
  using (
    public.fn_is_platform_admin()
    or (organization_id is not null
        and organization_id in (select public.fn_user_org_ids())
        and public.fn_role_at_least(organization_id, 'manager'))
  );

-- A restritiva de segundo fator passa a enxergar privilégio por coluna. Sem isto, a
-- primeira varredura depois do recorte abaixo tiraria a policy da lista de exclusão.
-- No baseline esta definição fica no lugar da antiga, antes da varredura de anon.
create or replace function public.fn_aplicar_mfa_provada()
returns void language plpgsql set search_path = public as $f$
declare r record;
begin
  for r in
    select c.oid, c.relname from pg_class c join pg_namespace n on n.oid = c.relnamespace
     where n.nspname = 'public' and c.relkind = 'r' and c.relrowsecurity
       and (exists (select 1 from pg_attribute a
                     where a.attrelid = c.oid and a.attname = 'organization_id' and not a.attisdropped)
            or c.relname = 'organizations')
  loop
    execute format('drop policy if exists mfa_provada on public.%I', r.relname);
    execute format('drop policy if exists mfa_provada_insert on public.%I', r.relname);
    execute format('drop policy if exists mfa_provada_update on public.%I', r.relname);
    execute format('drop policy if exists mfa_provada_delete on public.%I', r.relname);
    if not (has_any_column_privilege('authenticated', r.oid, 'select')
         or has_table_privilege('authenticated', r.oid, 'insert')
         or has_table_privilege('authenticated', r.oid, 'update')
         or has_table_privilege('authenticated', r.oid, 'delete')) then
      continue;
    end if;
    if r.relname in ('organizations', 'user_organizations') then
      execute format('create policy mfa_provada_insert on public.%I as restrictive for insert to authenticated with check ((select public.fn_sessao_alcanca_dados()))', r.relname);
      execute format('create policy mfa_provada_update on public.%I as restrictive for update to authenticated using ((select public.fn_sessao_alcanca_dados())) with check ((select public.fn_sessao_alcanca_dados()))', r.relname);
      execute format('create policy mfa_provada_delete on public.%I as restrictive for delete to authenticated using ((select public.fn_sessao_alcanca_dados()))', r.relname);
    else
      execute format('create policy mfa_provada on public.%I as restrictive for all to authenticated using ((select public.fn_sessao_alcanca_dados())) with check ((select public.fn_sessao_alcanca_dados()))', r.relname);
    end if;
  end loop;
end $f$;
revoke execute on function public.fn_aplicar_mfa_provada() from public, anon, authenticated, service_role;

-- Lista de exclusão: a sessão lê as colunas da tela. O hash do telefone é só do
-- servidor, que aplica o veto com a chave de serviço.
revoke select on public.campaign_suppressions from authenticated;
grant select (id, organization_id, contact_id, address_tail, reason, source, created_by, created_at)
  on public.campaign_suppressions to authenticated;

-- Proposta: segue o negócio. A linha sem negócio segue por empresa, porque não há
-- dono a conferir. A escrita dos itens já pergunta por `crm_proposals` e herda isto.
drop policy if exists crm_proposals_select on public.crm_proposals;
create policy crm_proposals_select on public.crm_proposals for select
  using (
    public.fn_is_platform_admin()
    or (organization_id in (select public.fn_user_org_ids())
        and (lead_id is null or exists (
          select 1 from public.crm_leads l
           where l.id = crm_proposals.lead_id
             and l.organization_id = crm_proposals.organization_id
             and public.fn_can_view_lead(l.organization_id, l.owner_user_id))))
  );
drop policy if exists crm_proposals_insert on public.crm_proposals;
create policy crm_proposals_insert on public.crm_proposals for insert
  with check (
    organization_id in (select public.fn_user_org_ids())
    and public.fn_role_at_least(organization_id, 'agent')
    and status = 'rascunho'
    and (lead_id is null or exists (
      select 1 from public.crm_leads l
       where l.id = crm_proposals.lead_id
         and l.organization_id = crm_proposals.organization_id
         and public.fn_can_view_lead(l.organization_id, l.owner_user_id)))
  );
drop policy if exists crm_proposals_update on public.crm_proposals;
create policy crm_proposals_update on public.crm_proposals for update
  using (
    organization_id in (select public.fn_user_org_ids())
    and public.fn_role_at_least(organization_id, 'agent')
    and status in ('rascunho', 'enviada')
    and (lead_id is null or exists (
      select 1 from public.crm_leads l
       where l.id = crm_proposals.lead_id
         and l.organization_id = crm_proposals.organization_id
         and public.fn_can_view_lead(l.organization_id, l.owner_user_id)))
  )
  with check (
    organization_id in (select public.fn_user_org_ids())
    and public.fn_role_at_least(organization_id, 'agent')
    and (lead_id is null or exists (
      select 1 from public.crm_leads l
       where l.id = crm_proposals.lead_id
         and l.organization_id = crm_proposals.organization_id
         and public.fn_can_view_lead(l.organization_id, l.owner_user_id)))
  );
drop policy if exists crm_proposal_items_select on public.crm_proposal_items;
create policy crm_proposal_items_select on public.crm_proposal_items for select
  using (
    public.fn_is_platform_admin()
    or (organization_id in (select public.fn_user_org_ids())
        and exists (select 1 from public.crm_proposals p
                     where p.id = crm_proposal_items.proposal_id
                       and p.organization_id = crm_proposal_items.organization_id))
  );
drop policy if exists "propostas: leitura por organizacao" on storage.objects;
create policy "propostas: leitura por organizacao" on storage.objects for select
  using (
    bucket_id = 'propostas'
    and (split_part(name, '/', 1))::uuid in (select public.fn_user_org_ids())
    and exists (select 1 from public.crm_proposals p
                 where p.organization_id = (split_part(objects.name, '/', 1))::uuid
                   and p.pdf_path = objects.name)
  );

-- Sugestão de retomada: segue o negócio, e decidir pede `agent`. Quem cria e apaga é
-- o vigia, com a chave de serviço.
drop policy if exists tenant_isolation_crm_lead_reactivations_all on public.crm_lead_reactivations;
drop policy if exists tenant_isolation_crm_lead_reactivations_select on public.crm_lead_reactivations;
drop policy if exists tenant_isolation_crm_lead_reactivations_update on public.crm_lead_reactivations;
create policy tenant_isolation_crm_lead_reactivations_select on public.crm_lead_reactivations for select
  using (
    organization_id in (select public.fn_user_org_ids())
    and exists (select 1 from public.crm_leads l
                 where l.id = crm_lead_reactivations.lead_id
                   and l.organization_id = crm_lead_reactivations.organization_id
                   and public.fn_can_view_lead(l.organization_id, l.owner_user_id))
  );
create policy tenant_isolation_crm_lead_reactivations_update on public.crm_lead_reactivations for update
  using (
    organization_id in (select public.fn_user_org_ids())
    and public.fn_role_at_least(organization_id, 'agent')
    and exists (select 1 from public.crm_leads l
                 where l.id = crm_lead_reactivations.lead_id
                   and l.organization_id = crm_lead_reactivations.organization_id
                   and public.fn_can_view_lead(l.organization_id, l.owner_user_id))
  )
  with check (
    organization_id in (select public.fn_user_org_ids())
    and public.fn_role_at_least(organization_id, 'agent')
    and exists (select 1 from public.crm_leads l
                 where l.id = crm_lead_reactivations.lead_id
                   and l.organization_id = crm_lead_reactivations.organization_id
                   and public.fn_can_view_lead(l.organization_id, l.owner_user_id))
  );
revoke insert, delete on table public.crm_lead_reactivations from authenticated;
