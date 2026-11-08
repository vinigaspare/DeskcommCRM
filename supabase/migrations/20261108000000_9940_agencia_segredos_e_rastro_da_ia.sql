-- manifest: Quatro pendências da auditoria de 04/11/2026 que seguiam abertas no código de 07/11. A agência só copia como modelo uma empresa em que quem cria ainda tem vínculo ativo (erro `modelo_sem_acesso`). Remover a agência revoga também os tokens de integração e os convites pendentes que as pessoas dela criaram. A sessão deixa de ler as colunas cifradas de `external_db_connections`, `voip_trunk_settings` e `organizations.mcp_externo_chave_*`, e de gravar as de `ai_provider_credentials`, o que fecha o transplante de texto cifrado entre credenciais. O rastro do turno da IA passa a ser lido só por gerente para cima, como a rota que o mostra. Idempotente.

-- ---- pendências da auditoria: agência, segredos e rastro da IA (migration 9940) ----

-- 1. O modelo da agência. A ligação em `agencia_empresas` não basta: o dono pode ter
-- revogado a pessoa da agência na empresa dele, e ela seguia copiando a configuração
-- inteira (agentes, automações, respostas) para a empresa de outro cliente.
create or replace function public.fn_agencia_criar_empresa(
  p_actor uuid, p_agencia uuid, p_modelo uuid, p_request jsonb
) returns jsonb
language plpgsql security definer
set search_path = public, pg_temp
as $$
declare
  org public.organizations%rowtype;
  v_nome text := nullif(trim(p_request->>'display_name'), '');
  v_slug text := nullif(trim(p_request->>'slug'), '');
begin
  if not exists (
    select 1 from public.user_organizations uo
      join public.organizations o on o.id = uo.organization_id
     where uo.organization_id = p_agencia and uo.user_id = p_actor
       and uo.revoked_at is null and uo.role = 'admin'
       and not uo.via_agencia and not uo.provisional_until_handover
       and o.e_agencia
  ) then
    raise exception 'agencia_required' using errcode = '42501';
  end if;
  if p_modelo is distinct from p_agencia and not exists (
    select 1 from public.agencia_empresas ae where ae.agencia_id = p_agencia and ae.organization_id = p_modelo
  ) then
    raise exception 'modelo_invalido' using errcode = '22023';
  end if;
  if p_modelo is distinct from p_agencia and not exists (
    select 1 from public.user_organizations uo
     where uo.organization_id = p_modelo and uo.user_id = p_actor and uo.revoked_at is null
  ) then
    raise exception 'modelo_sem_acesso' using errcode = '42501';
  end if;
  if v_nome is null or v_slug is null then
    raise exception 'nome_obrigatorio' using errcode = '22023';
  end if;

  insert into public.organizations(display_name, slug, legal_name, status, settings, created_by)
    values (v_nome, v_slug, coalesce(nullif(trim(p_request->>'legal_name'), ''), v_nome), 'active', '{}'::jsonb, p_actor)
    returning * into org;
  insert into public.user_organizations(organization_id, user_id, role, accepted_at, interface_settings, via_agencia)
    values (org.id, p_actor, 'admin', now(), '{"preset":"completa"}'::jsonb, true);
  insert into public.agencia_empresas(agencia_id, organization_id, modelo_id, criada_por)
    values (p_agencia, org.id, p_modelo, p_actor);

  return jsonb_build_object('id', org.id, 'slug', org.slug, 'display_name', org.display_name,
    'invite_id', gen_random_uuid(), 'issued_at', floor(extract(epoch from now()))::bigint);
end $$;
revoke execute on function public.fn_agencia_criar_empresa(uuid, uuid, uuid, jsonb) from public, anon, authenticated;
grant execute on function public.fn_agencia_criar_empresa(uuid, uuid, uuid, jsonb) to service_role;

-- 2. Remover a agência. Encerrar os vínculos `via_agencia` não alcançava o que as
-- pessoas da agência deixaram: o token de integração seguia valendo (a validação não
-- olha quem o emitiu) e o convite pendente seguia aceitável. Quem é da agência é quem
-- tem vínculo `via_agencia` na empresa, ativo ou já encerrado.
create or replace function public.fn_empresa_remover_agencia(p_actor uuid, p_empresa uuid)
returns jsonb
language plpgsql security definer
set search_path = public, pg_temp
as $$
declare
  v_vinculos integer;
  v_tokens integer;
  v_convites integer;
  v_agencia uuid;
  v_pessoas uuid[];
begin
  if not exists (
    select 1 from public.user_organizations uo
     where uo.organization_id = p_empresa and uo.user_id = p_actor
       and uo.revoked_at is null and uo.role = 'admin'
       and not uo.via_agencia and not uo.provisional_until_handover
  ) then
    raise exception 'dono_required' using errcode = '42501';
  end if;
  delete from public.agencia_empresas where organization_id = p_empresa returning agencia_id into v_agencia;
  select coalesce(array_agg(uo.user_id), '{}') into v_pessoas
    from public.user_organizations uo
   where uo.organization_id = p_empresa and uo.via_agencia;
  update public.user_organizations
     set revoked_at = now(), updated_at = now()
   where organization_id = p_empresa and via_agencia and revoked_at is null;
  get diagnostics v_vinculos = row_count;
  update public.api_tokens
     set revoked_at = now(), revoked_by = p_actor, updated_at = now()
   where organization_id = p_empresa and revoked_at is null and created_by = any(v_pessoas);
  get diagnostics v_tokens = row_count;
  update public.team_invites
     set revoked_at = now(), revoked_by = p_actor, updated_at = now()
   where organization_id = p_empresa and accepted_at is null and revoked_at is null
     and invited_by = any(v_pessoas);
  get diagnostics v_convites = row_count;
  return jsonb_build_object('agencia_id', v_agencia, 'vinculos_encerrados', v_vinculos,
    'tokens_revogados', v_tokens, 'convites_revogados', v_convites);
end $$;
revoke execute on function public.fn_empresa_remover_agencia(uuid, uuid) from public, anon, authenticated;
grant execute on function public.fn_empresa_remover_agencia(uuid, uuid) to service_role;

-- 3. Texto cifrado fora do alcance da sessão. Toda chave cifrada da instalação usa a
-- mesma AI_CRED_AES_KEY sem dado associado, então um texto cifrado abre em qualquer
-- linha. Um admin lia o cifrado da senha do banco externo, do trunk ou da chave do
-- MCP externo, gravava na própria credencial de IA `custom` e pedia a revalidação:
-- o servidor decifrava e mandava o valor ao endereço que ele escolheu. Quem lê e grava
-- essas colunas é sempre a chave de serviço; a sessão só precisa das outras.
--
-- A lista de colunas sai do catálogo a cada aplicação: coluna nova entra sozinha na
-- próxima, sem o "permission denied" que esvaziaria a tela. O `revoke` de tabela leva
-- junto o grant de coluna anterior, então reaplicar não acumula.
do $$
declare
  t record;
  v_cols text;
begin
  for t in
    select * from (values
      ('external_db_connections', array['password_encrypted', 'password_iv', 'password_tag']),
      ('voip_trunk_settings', array['password_encrypted', 'password_iv', 'password_tag']),
      ('organizations', array['mcp_externo_chave_encrypted', 'mcp_externo_chave_iv', 'mcp_externo_chave_tag'])
    ) as x(tabela, segredo)
  loop
    if to_regclass('public.' || t.tabela) is null then
      continue;
    end if;
    select string_agg(quote_ident(a.attname), ', ' order by a.attnum) into v_cols
      from pg_attribute a
     where a.attrelid = ('public.' || t.tabela)::regclass
       and a.attnum > 0 and not a.attisdropped
       and a.attname <> all (t.segredo);
    execute format('revoke select on table public.%I from anon, authenticated', t.tabela);
    -- anon fica sem nada: em `organizations` ele já esbarrava na policy, que chama
    -- fn_user_org_ids, fechada para anon.
    execute format('grant select (%s) on table public.%I to authenticated', v_cols, t.tabela);
  end loop;

  -- A metade da escrita: a credencial de IA não recebe texto cifrado pela sessão.
  -- Ler já era por coluna desde a 0150.
  if to_regclass('public.ai_provider_credentials') is not null then
    select string_agg(quote_ident(a.attname), ', ' order by a.attnum) into v_cols
      from pg_attribute a
     where a.attrelid = 'public.ai_provider_credentials'::regclass
       and a.attnum > 0 and not a.attisdropped
       and a.attname <> all (array['api_key_encrypted', 'api_key_iv', 'api_key_tag']);
    revoke insert, update on table public.ai_provider_credentials from anon, authenticated;
    execute format('grant update (%s) on table public.ai_provider_credentials to authenticated', v_cols);
  end if;
end $$;

-- 4. O rastro do turno da IA guarda o texto do erro do provedor e da ferramenta sem
-- redação, e a rota que o mostra já era só de gerente. A leitura pela REST passa a ser
-- igual à da rota.
drop policy if exists tenant_isolation_agent_turn_traces_select on public.agent_turn_traces;
create policy tenant_isolation_agent_turn_traces_select on public.agent_turn_traces for select using (organization_id in (select public.fn_user_org_ids()) and public.fn_role_at_least(organization_id, 'manager'));

notify pgrst, 'reload schema';
-- ---- fim: pendências da auditoria (migration 9940) ----
