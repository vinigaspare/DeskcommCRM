-- manifest: Tabelas que o agente e a cadeia de envio leem deixam de aceitar escrita da sessão, e mensagem, ligação, número, auditoria, fila de remoção e rascunho de proposta passam a cobrar papel ou campo do servidor. Achados de escrita por papel baixo da auditoria de 04/11/2026.
--
-- O texto derivado de mídia entra no prompt do agente: só o servidor o grava.
create or replace function public.fn_derivado_de_midia_so_pelo_servidor()
returns trigger language plpgsql set search_path = '' as $$
begin
  if current_user not in ('authenticated', 'anon') then return new; end if;
  if (tg_op = 'INSERT' and new.media_derived_text is not null)
     or (tg_op = 'UPDATE' and new.media_derived_text is distinct from old.media_derived_text) then
    raise exception 'derivado_de_midia_so_pelo_servidor' using errcode = '42501';
  end if;
  return new;
end $$;
revoke execute on function public.fn_derivado_de_midia_so_pelo_servidor() from public, anon, authenticated;
drop trigger if exists trg_derivado_de_midia_so_pelo_servidor on public.messages;
create trigger trg_derivado_de_midia_so_pelo_servidor
  before insert or update on public.messages
  for each row execute function public.fn_derivado_de_midia_so_pelo_servidor();

-- Ligação: o gerente segue pela rota manual de SIP. O atendente só abre a própria
-- ligação do WhatsApp, assume a sem dono e completa a linha que a ponte criou. O
-- resto (situação, transcrição, encerramento) é do servidor, porque a fila e o
-- limite por dia leem estas colunas.
create or replace function public.fn_voice_calls_campos_do_servidor()
returns trigger language plpgsql set search_path = '' as $$
declare
  v_livres constant text[] := array['direction', 'contact_id', 'created_by', 'owner_user_id', 'updated_at'];
begin
  if current_user not in ('authenticated', 'anon') then return new; end if;
  if public.fn_role_at_least(new.organization_id, 'manager') then return new; end if;
  if tg_op = 'INSERT' then
    if new.provider = 'sip' or new.created_by is distinct from auth.uid()
       or new.owner_user_id is distinct from auth.uid() or new.status <> 'starting' then
      raise exception 'voice_calls_campo_do_servidor' using errcode = '42501';
    end if;
    return new;
  end if;
  if old.provider = 'sip'
     or new.owner_user_id is distinct from auth.uid()
     or (old.owner_user_id is not null and old.owner_user_id is distinct from auth.uid())
     or (old.created_by is not null and new.created_by is distinct from old.created_by)
     or (old.created_by is null and new.created_by is not null and new.created_by is distinct from auth.uid())
     or (to_jsonb(new) - v_livres) is distinct from (to_jsonb(old) - v_livres) then
    raise exception 'voice_calls_campo_do_servidor' using errcode = '42501';
  end if;
  return new;
end $$;
revoke execute on function public.fn_voice_calls_campos_do_servidor() from public, anon, authenticated;
drop trigger if exists trg_voice_calls_campos_do_servidor on public.voice_calls;
create trigger trg_voice_calls_campos_do_servidor
  before insert or update on public.voice_calls
  for each row execute function public.fn_voice_calls_campos_do_servidor();

-- Número e tronco não mudam depois de criados.
create or replace function public.fn_numero_e_tronco_nao_mudam()
returns trigger language plpgsql set search_path = '' as $$
begin
  if current_user not in ('authenticated', 'anon') then return new; end if;
  if new.number is distinct from old.number or new.trunk_endpoint is distinct from old.trunk_endpoint then
    raise exception 'numero_e_tronco_nao_mudam' using errcode = '42501';
  end if;
  return new;
end $$;
revoke execute on function public.fn_numero_e_tronco_nao_mudam() from public, anon, authenticated;
drop trigger if exists trg_numero_e_tronco_nao_mudam on public.phone_numbers;
create trigger trg_numero_e_tronco_nao_mudam
  before update on public.phone_numbers
  for each row execute function public.fn_numero_e_tronco_nao_mudam();

-- Rascunho de proposta: destino e documento são do servidor. Valor e pendência de
-- preço ficam de fora porque PATCH e assistant/apply os gravam com a sessão.
create or replace function public.fn_crm_proposals_transicao_da_sessao()
returns trigger language plpgsql set search_path = public, pg_temp as $$
declare
  -- o que só o ENVIO escreve (numeração, arquivo, mensagem, retorno)
  v_envio constant text[] := array['numero', 'ano', 'versao', 'substitui_id', 'sent_at',
    'sent_by_user_id', 'pdf_path', 'message_id', 'retorno_id', 'template_snapshot', 'rendered_snapshot'];
  -- o que decidir e descartar mudam
  v_decisao constant text[] := array['status', 'decided_at', 'decided_by_user_id',
    'decision_reason', 'updated_at'];
  -- destino e documento: nascem na criação ou vêm das rotas do servidor
  v_destino constant text[] := array['lead_id', 'contact_id', 'conversation_id',
    'template_slug', 'template_version', 'secoes_editadas'];
  v_new jsonb := to_jsonb(new);
  v_old jsonb;
begin
  if current_user not in ('authenticated', 'anon') then
    return new;
  end if;
  if tg_op = 'INSERT' then
    if exists (select 1 from unnest(v_envio) k where k <> 'versao' and v_new -> k <> 'null'::jsonb)
       or coalesce(v_new ->> 'versao', '1') <> '1' then
      raise exception 'proposta_envio_e_do_servidor' using errcode = '42501';
    end if;
    if new.template_slug is not null or new.template_version is not null or new.secoes_editadas is not null
       or (new.lead_id is not null and new.contact_id is distinct from
           (select l.contact_id from public.crm_leads l where l.id = new.lead_id)) then
      raise exception 'proposta_campo_do_servidor' using errcode = '42501';
    end if;
    return new;
  end if;
  v_old := to_jsonb(old);
  if old.status = 'rascunho' and new.status = 'rascunho' then
    -- editar o rascunho: o conteúdo muda, o que é do envio e o destino não
    if exists (select 1 from unnest(v_envio) k where v_new -> k is distinct from v_old -> k) then
      raise exception 'proposta_envio_e_do_servidor' using errcode = '42501';
    end if;
    if exists (select 1 from unnest(v_destino) k where v_new -> k is distinct from v_old -> k) then
      raise exception 'proposta_campo_do_servidor' using errcode = '42501';
    end if;
  elsif (old.status = 'enviada' and new.status in ('aceita', 'recusada'))
     or (old.status = 'rascunho' and new.status = 'cancelada'
         and public.fn_role_at_least(new.organization_id, 'manager')) then
    -- decidir (agent) ou descartar (manager): só a decisão muda
    if (v_new - v_decisao) is distinct from (v_old - v_decisao) then
      raise exception 'proposta_transicao_negada' using errcode = '42501';
    end if;
  else
    raise exception 'proposta_transicao_negada' using errcode = '42501';
  end if;
  return new;
end;
$$;

-- Daqui em diante nada cria função: o resto vai ao fim do baseline, depois da varredura de anon.

-- Estas tabelas só são gravadas com a chave de serviço; a policy `for all` de
-- empresa deixava o papel de leitura mudar memória, aviso de IA, ritmo e travas de
-- envio pela REST. A leitura segue como está. `lead_checkpoints` fica de fora do
-- revoke porque `conversations/[id]/reactivate-bot` grava com a sessão.
revoke insert, update, delete, truncate on table
  public.org_memory_entries, public.org_memory_versions, public.org_memory_pointers,
  public.skill_versions, public.skill_pointers, public.channel_knobs, public.llm_calls, public.lead_notes,
  public.disclosure_template_versions, public.disclosure_template_pointers,
  public.promise_table_versions, public.promise_table_pointers,
  public.playbook_versions, public.playbook_pointers,
  public.send_ledger, public.pacing_ledger, public.outbound_copies, public.channel_session_health
  from authenticated, anon;

-- A policy `for all` de empresa vira só leitura, com o mesmo predicado. Sem isto
-- ela seguiria valendo para o caso de um grant voltar numa reaplicação do dump.
do $$
declare r record; v_nome text;
begin
  for r in
    select c.relname, p.polname, pg_get_expr(p.polqual, p.polrelid) as qual
      from pg_policy p join pg_class c on c.oid = p.polrelid join pg_namespace n on n.oid = c.relnamespace
     where n.nspname = 'public' and p.polcmd = '*' and p.polpermissive
       and c.relname in ('org_memory_entries', 'org_memory_versions', 'org_memory_pointers',
         'skill_versions', 'skill_pointers', 'channel_knobs', 'llm_calls', 'lead_notes',
         'disclosure_template_versions', 'disclosure_template_pointers',
         'promise_table_versions', 'promise_table_pointers', 'playbook_versions', 'playbook_pointers',
         'send_ledger', 'pacing_ledger', 'outbound_copies', 'channel_session_health')
  loop
    v_nome := 'leitura_' || r.relname;
    execute format('drop policy %I on public.%I', r.polname, r.relname);
    execute format('drop policy if exists %I on public.%I', v_nome, r.relname);
    execute format('create policy %I on public.%I for select using (%s)', v_nome, r.relname, r.qual);
  end loop;
end $$;

drop policy if exists tenant_isolation_lead_checkpoints_all on public.lead_checkpoints;
drop policy if exists tenant_isolation_lead_checkpoints_read on public.lead_checkpoints;
drop policy if exists tenant_isolation_lead_checkpoints_write on public.lead_checkpoints;
create policy tenant_isolation_lead_checkpoints_read on public.lead_checkpoints for select
  using (organization_id in (select public.fn_user_org_ids()));
create policy tenant_isolation_lead_checkpoints_write on public.lead_checkpoints for all
  using (organization_id in (select public.fn_user_org_ids()) and public.fn_role_at_least(organization_id, 'agent'))
  with check (organization_id in (select public.fn_user_org_ids()) and public.fn_role_at_least(organization_id, 'agent'));

-- Mensagem: papel de atendente para escrever. O texto derivado de mídia entra no
-- prompt do agente, então só o servidor o grava.
drop policy if exists "messages_insert" on public.messages;
create policy "messages_insert" on public.messages for insert with check (
  (organization_id in (select public.fn_user_org_ids()) and public.fn_role_at_least(organization_id, 'agent'))
  or public.fn_is_platform_admin_full());
drop policy if exists "messages_update" on public.messages;
create policy "messages_update" on public.messages for update using (
  (organization_id in (select public.fn_user_org_ids()) and public.fn_role_at_least(organization_id, 'agent'))
  or public.fn_is_platform_admin_full()
) with check (
  (organization_id in (select public.fn_user_org_ids()) and public.fn_role_at_least(organization_id, 'agent'))
  or public.fn_is_platform_admin_full());
drop policy if exists "messages_delete" on public.messages;
create policy "messages_delete" on public.messages for delete using (
  (organization_id in (select public.fn_user_org_ids()) and public.fn_role_at_least(organization_id, 'agent'))
  or public.fn_is_platform_admin_full());

revoke delete, truncate on table public.voice_calls from authenticated, anon;

-- Número: leitura por empresa, escrita de gerente, o piso das rotas. O número e o
-- tronco não mudam depois de criados.
drop policy if exists phone_numbers_isolation on public.phone_numbers;
drop policy if exists phone_numbers_select on public.phone_numbers;
drop policy if exists phone_numbers_insert on public.phone_numbers;
drop policy if exists phone_numbers_update on public.phone_numbers;
drop policy if exists phone_numbers_delete on public.phone_numbers;
create policy phone_numbers_select on public.phone_numbers for select
  using (organization_id in (select public.fn_user_org_ids()));
create policy phone_numbers_insert on public.phone_numbers for insert
  with check (organization_id in (select public.fn_user_org_ids()) and public.fn_role_at_least(organization_id, 'manager'));
create policy phone_numbers_update on public.phone_numbers for update
  using (organization_id in (select public.fn_user_org_ids()) and public.fn_role_at_least(organization_id, 'manager'))
  with check (organization_id in (select public.fn_user_org_ids()) and public.fn_role_at_least(organization_id, 'manager'));
create policy phone_numbers_delete on public.phone_numbers for delete
  using (organization_id in (select public.fn_user_org_ids()) and public.fn_role_at_least(organization_id, 'manager'));

-- Auditoria: o produto grava com a chave de serviço. O caminho por sessão, que só
-- existe em desenvolvimento sem a chave, não forja ator nem marcador.
drop policy if exists "audit_log_insert_tenant_member" on public.api_audit_log;
create policy "audit_log_insert_tenant_member" on public.api_audit_log for insert to authenticated with check (
  organization_id in (select public.fn_user_org_ids())
  and actor_user_id = auth.uid()
  and not bypassed_rls
  and not acting_as_platform_admin
);

-- Fila de remoção: todos os escritores usam a chave de serviço, e o dreno apaga com
-- ela o bucket e o caminho da linha.
revoke all on table public.storage_redaction_queue from anon, authenticated;
drop policy if exists tenant_isolation_storage_redaction_queue_all on public.storage_redaction_queue;

do $$ begin
  perform public.fn_aplicar_travas_de_suporte();
  perform public.fn_aplicar_mfa_provada();
end $$;
