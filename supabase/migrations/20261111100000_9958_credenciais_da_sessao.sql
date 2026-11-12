-- manifest: Pela sessão, o token de API só nasce como integração em nome de quem cria e só muda para ser revogado; o vínculo com a empresa só nasce pelo servidor e não troca de pessoa nem de empresa por UPDATE; a exportação do titular no Storage só é lida por admin; e o token da URL de entrada do canal, a URL registrada na Meta e as credenciais cifradas do canal saem da leitura da sessão por grant de coluna. Idempotente.
-- ---- credenciais: token de uso, exportação do titular e token do canal (migration 9958) ----
--
-- Não cria função, então fica depois da VARREDURA anon. Mexe só em policy e grant,
-- e mantém o INSERT de tabela de `api_tokens` e `user_organizations`: as travas do
-- suporte (0274) e a `mfa_provada` (9927) continuam vendo as duas tabelas como
-- graváveis pela sessão, e o conjunto de travas não muda entre a primeira e a
-- segunda aplicação.
--
-- 1. api_tokens. Pela sessão, quem administra a empresa cria token de INTEGRAÇÃO
-- em nome próprio (a tela de Tokens de API) e revoga. Token de uso e de
-- implantação nascem só pelo servidor (`/api/v1/mcp-tokens`), sempre em nome de
-- quem pede: o de uso carrega o papel e a responsabilidade da pessoa, e uma linha
-- que não troca de dono nem de hash pela sessão é o que garante isso. Antes, a
-- policy `for all` deixava o admin gravar qualquer `tipo`, `user_id` e
-- `token_hash`, inclusive por UPDATE numa linha que já existia.
drop policy if exists "api_tokens_admin_write" on public.api_tokens;
drop policy if exists api_tokens_sessao_cria_integracao on public.api_tokens;
create policy api_tokens_sessao_cria_integracao on public.api_tokens for insert
  with check (
    (public.fn_role_at_least(organization_id, 'admin') or public.fn_is_platform_admin_full())
    and created_by = auth.uid()
    and tipo = 'integracao'
    and user_id is null
  );
drop policy if exists api_tokens_sessao_revoga on public.api_tokens;
create policy api_tokens_sessao_revoga on public.api_tokens for update
  using (public.fn_role_at_least(organization_id, 'admin') or public.fn_is_platform_admin_full())
  with check (
    (public.fn_role_at_least(organization_id, 'admin') or public.fn_is_platform_admin_full())
    and revoked_at is not null
    and revoked_by = auth.uid()
  );
-- Sem policy de DELETE: a sessão não apaga token, revoga. A revogação só toca as
-- três colunas que a rota grava (`updated_at` também é do gatilho de toque). O
-- `revoke` de tabela leva junto o grant de coluna anterior: reaplicar não acumula.
revoke update on table public.api_tokens from anon, authenticated;
grant update (revoked_at, revoked_by, updated_at) on table public.api_tokens to authenticated;

-- O vínculo com a empresa nasce só pelo servidor (cadastro, convite aceito,
-- agência), todos `security definer` ou com a chave de serviço. Pela sessão, só o
-- admin da instalação com o código provado, como medem as invariantes da 0757.
-- A mesma pessoa não troca de linha por UPDATE: `user_id` e `organization_id`
-- saem do grant de coluna, e o resto (papel, revogação, interface) segue como era.
drop policy if exists "user_orgs_insert" on public.user_organizations;
create policy "user_orgs_insert" on public.user_organizations for insert
  with check (public.fn_is_platform_admin_full());

do $$
declare
  v_cols text;
begin
  select string_agg(quote_ident(a.attname), ', ' order by a.attnum) into v_cols
    from pg_attribute a
   where a.attrelid = 'public.user_organizations'::regclass
     and a.attnum > 0 and not a.attisdropped and a.attgenerated = ''
     and a.attname <> all (array['user_id', 'organization_id']);
  revoke update on table public.user_organizations from authenticated;
  execute format('grant update (%s) on table public.user_organizations to authenticated', v_cols);
end $$;

-- 2. Bucket lgpd-exports. Guarda a exportação do titular (todos os dados pessoais
-- dele) e o atestado de apagamento. Quem os gera e entrega é o servidor, depois de
-- conferir que a pessoa administra a empresa; pela sessão a leitura passa a pedir
-- o mesmo papel.
do $$
begin
  if to_regclass('storage.objects') is not null then
    drop policy if exists "tenant_read_lgpd_exports" on storage.objects;
    create policy "tenant_read_lgpd_exports" on storage.objects for select
      using (
        bucket_id = 'lgpd-exports'
        and exists (
          select 1 from public.user_organizations uo
          where uo.user_id = auth.uid()
            and uo.revoked_at is null
            and uo.organization_id = (split_part(name, '/', 1))::uuid
        )
        and public.fn_role_at_least((split_part(name, '/', 1))::uuid, 'admin')
      );
  end if;
exception when insufficient_privilege then
  raise notice 'tenant_read_lgpd_exports em storage.objects exige o dono da tabela; siga pelo painel do Supabase';
end $$;

-- 3. channel_sessions. `webhook_path_token` é o segredo da URL de entrada do canal
-- (WAHA, Meta, social, chat do site), e `meta_webhook_override_uri` é essa mesma
-- URL registrada na Meta. As colunas `*_encrypted` guardam a credencial do canal
-- cifrada com a chave da instalação. Quem as lê é sempre a chave de serviço: a
-- ingestão, a conexão, a rotação e a tela do canal oficial, que mostra a URL ao
-- admin pela rota. A sessão segue lendo o resto da linha. Molde da 0150 e da 9940:
-- a lista sai do catálogo a cada aplicação, então coluna nova entra sozinha sem o
-- "permission denied" que esvaziaria a tela, e o `revoke` de tabela leva junto o
-- grant de coluna anterior.
-- `anon` fica com o grant do corpo do dump: a policy de leitura chama funções
-- fechadas para ele, e revogar só aqui seria concessão refeita a cada update.
do $$
declare
  v_cols text;
begin
  select string_agg(quote_ident(a.attname), ', ' order by a.attnum) into v_cols
    from pg_attribute a
   where a.attrelid = 'public.channel_sessions'::regclass
     and a.attnum > 0 and not a.attisdropped
     and a.attname <> all (array['webhook_path_token', 'meta_webhook_override_uri'])
     and a.attname not like '%\_encrypted';
  revoke select on table public.channel_sessions from authenticated;
  execute format('grant select (%s) on table public.channel_sessions to authenticated', v_cols);
end $$;

notify pgrst, 'reload schema';
-- ---- fim: credenciais: token de uso, exportação do titular e token do canal (migration 9958) ----
