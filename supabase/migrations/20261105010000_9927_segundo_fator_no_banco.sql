-- manifest: A sessão sem o segundo fator deixa de alcançar dados pela REST: policy restritiva em toda tabela de empresa, régua estrita em fn_is_platform_admin e prova em decrypt_cpf. Achados supabase/rls:sem-exigencia-de-aal e fn_is_platform_admin+decrypt_cpf da auditoria de 04/11/2026.
--
-- Até aqui quem tem fator e entrou só com a senha era barrado nas rotas
-- (`mfaEmDivida`) e não no banco: com o JWT da própria sessão, a REST devolvia e
-- gravava como se o segundo fator não existisse, inclusive `api_tokens`, que é
-- credencial durável.
--
-- `user_organizations` e `organizations` ficam legíveis: o layout precisa delas
-- para saber para onde mandar a pessoa antes do desafio em /login/mfa. A escrita
-- nelas fecha como nas outras.
--
-- O token de uso (`lib/mcp/sessao-da-pessoa.ts`) abre sessão `aal1` no servidor,
-- depois de a pessoa ter provado o fator para emitir o token. A sessão dele fica
-- registrada em `sessoes_de_token_de_uso`, que só a chave de serviço escreve, e
-- só `fn_sessao_alcanca_dados` a lê: `fn_session_mfa_proven` não muda, então o que
-- exige prova de fator segue recusando pelo MCP.

create table if not exists public.sessoes_de_token_de_uso (
  session_id uuid primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  expires_at timestamptz not null
);
alter table public.sessoes_de_token_de_uso enable row level security;
revoke all on table public.sessoes_de_token_de_uso from public, anon, authenticated;
grant select, insert, update, delete on table public.sessoes_de_token_de_uso to service_role;

create or replace function public.fn_sessao_alcanca_dados()
returns boolean language sql stable security definer set search_path = public as $$
  select public.fn_session_mfa_proven()
      or exists (
        select 1 from public.sessoes_de_token_de_uso s
         where s.user_id = auth.uid()
           and s.session_id::text = auth.jwt()->>'session_id'
           and s.expires_at > now());
$$;
revoke execute on function public.fn_sessao_alcanca_dados() from public, anon;
grant execute on function public.fn_sessao_alcanca_dados() to authenticated, service_role;

-- Só diz se a própria pessoa é da plataforma, sem olhar o fator. O portão do
-- `proxy.ts` usa isto para mandar quem tem o papel à tela de desafio, em vez de
-- /admin/forbidden. Não dá acesso a nada: quem decide é `fn_is_platform_admin`.
create or replace function public.fn_tem_papel_de_plataforma()
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.platform_admins
     where user_id = auth.uid() and revoked_at is null);
$$;
revoke execute on function public.fn_tem_papel_de_plataforma() from public, anon;
grant execute on function public.fn_tem_papel_de_plataforma() to authenticated, service_role;

-- A mesma régua de `fn_is_platform_admin_full`, sem o filtro de scope, para o
-- `support_readonly` continuar lendo depois de provar o fator.
create or replace function public.fn_is_platform_admin()
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.platform_admins pa
     where pa.user_id = auth.uid() and pa.revoked_at is null
       and (coalesce(auth.jwt()->>'aal','aal1') = 'aal2' or not exists (
         select 1 from auth.mfa_factors f
          where f.user_id = pa.user_id and f.factor_type = 'totp' and f.status = 'verified')));
$$;

create or replace function public.decrypt_cpf(p_contact_id uuid) returns text
    language plpgsql security definer
    set search_path to 'public', 'private', 'extensions', 'pg_temp'
    as $$
declare
  v_cipher bytea;
  v_org    uuid;
begin
  -- Sessão sem a prova do fator não decifra CPF (auditoria de 04/11/2026). Chamada
  -- sem usuário segue caindo em forbidden_org logo abaixo.
  if auth.uid() is not null and not public.fn_session_mfa_proven() then
    raise exception 'mfa_required' using errcode = '42501';
  end if;

  select cpf_encrypted, organization_id into v_cipher, v_org
    from public.contacts where id = p_contact_id;

  -- Guardas na MESMA ordem da 0240 (#754): null, depois o piso medido, depois a
  -- cara de pacote PGP, e só então decifra — `get_byte` em bytea vazio estoura.
  -- `contacts.cpf_encrypted` é nullable (não há linha de enfeite), mas cifra nova
  -- carrega guarda nova: é o que a catraca `credencial-de-enfeite` cobra.
  if v_cipher is null then return null; end if;
  if octet_length(v_cipher) < 66 then
    raise exception 'cpf_ciphertext_invalido';
  end if;
  if get_byte(v_cipher, 0) < 128 then
    raise exception 'cpf_ciphertext_invalido';
  end if;

  -- Tenancy: só quem pertence à organização do contato (ou o poder de
  -- plataforma com `scope = 'full'` e a sessão confirmada — ver a 0762).
  -- `fn_user_org_ids()` devolve SETOF uuid — a spec 02 escrevia
  -- `x.organization_id`, que não compila contra a assinatura real.
  if not exists (
    select 1 from public.fn_user_org_ids() o where o = v_org
  ) and not public.fn_is_platform_admin_full() then
    raise exception 'forbidden_org';
  end if;

  -- Papel: a mesma régua de getContactHandler (manager+), conferida também
  -- dentro da função, como fazem as funções irmãs.
  if not public.fn_role_at_least(v_org, 'manager') and not public.fn_is_platform_admin_full() then
    raise exception 'forbidden_role';
  end if;

  -- Audit antes do plaintext: decrypt sem rastro é decrypt que a LGPD não vê.
  insert into public.api_audit_log
    (organization_id, actor_user_id, action, resource_type, resource_id, metadata)
  values
    (v_org, auth.uid(), 'contact.cpf_decrypted', 'contact', p_contact_id,
     jsonb_build_object('purpose', current_setting('app.decrypt_purpose', true)));

  return pgp_sym_decrypt(v_cipher, private.fn_cpf_key());
end$$;
revoke execute on function public.decrypt_cpf(uuid) from public, anon;
grant  execute on function public.decrypt_cpf(uuid) to authenticated, service_role;

-- Varre o catálogo como `fn_aplicar_travas_de_suporte`: tabela nova ou de módulo
-- ganha a policy ao ser protegida. Tabela sem privilégio de sessão fica sem ela.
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
    if not (has_table_privilege('authenticated', r.oid, 'select')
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

create or replace function public.fn_proteger_modulo_provisionado()
returns void language plpgsql set search_path = public as $f$
begin
  perform public.fn_proteger_tabelas_de_organizacao();
  perform public.fn_aplicar_travas_de_suporte();
  perform public.fn_aplicar_mfa_provada();
end $f$;
revoke execute on function public.fn_proteger_modulo_provisionado() from public, anon, authenticated, service_role;

-- Daqui em diante nada cria função: o resto vai ao fim do baseline, depois da varredura de anon.

-- A própria linha sai da régua, ou o layout deixaria de reconhecer quem tem o
-- papel enquanto a pessoa ainda não provou o fator.
drop policy if exists "platform_admins_self" on public.platform_admins;
create policy "platform_admins_self" on public.platform_admins
  for select using (user_id = auth.uid() or public.fn_is_platform_admin());

do $$
begin
  if to_regclass('storage.objects') is not null then
    drop policy if exists mfa_provada on storage.objects;
    create policy mfa_provada on storage.objects as restrictive for all to authenticated
      using ((select public.fn_sessao_alcanca_dados()))
      with check ((select public.fn_sessao_alcanca_dados()));
  end if;
exception when insufficient_privilege then
  raise notice 'mfa_provada em storage.objects exige o dono da tabela; siga pelo painel do Supabase';
end $$;

do $$ begin perform public.fn_aplicar_mfa_provada(); end $$;
