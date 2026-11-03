-- manifest: Nautilus 6.10 (modelo para agência): `organizations.e_agencia` (só o dono da plataforma liga), `user_organizations.via_agencia` (vínculo de quem é da agência dentro da empresa do cliente: só o servidor cria, não ocupa vaga do plano e não é apagado quando o dono assume), a tabela `agencia_empresas` (qual agência criou qual empresa, a partir de qual modelo; RLS: a agência vê só as dela, a empresa vê a própria linha) e três funções só do `service_role`: criar empresa pela agência, entrar como agência e o dono remover a agência. Idempotente.
--
-- Por que funções novas e não um ramo em `fn_create_tenant_with_owner`: aquela
-- exige `platform_admins` com escopo `full`, e a agência não pode ganhar poder
-- de plataforma para criar empresa. Cada função confere o papel de quem chama
-- no banco, com o ator vindo do servidor (sessão validada pelo `getUser()`).

alter table public.organizations add column if not exists e_agencia boolean not null default false;
comment on column public.organizations.e_agencia is
  'Nautilus 6.10: a empresa é uma agência e pode criar empresas de clientes a partir de um modelo. Só o dono da plataforma liga (a escrita em organizations é só de platform admin).';

alter table public.user_organizations add column if not exists via_agencia boolean not null default false;
comment on column public.user_organizations.via_agencia is
  'Nautilus 6.10: vínculo de alguém da agência dentro da empresa do cliente. Nasce só pelo servidor, não ocupa vaga do plano e fica quando o dono assume; sai quando o dono remove a agência.';

create table if not exists public.agencia_empresas (
  id uuid primary key default gen_random_uuid(),
  agencia_id uuid not null references public.organizations(id) on delete cascade,
  organization_id uuid not null references public.organizations(id) on delete cascade,
  modelo_id uuid references public.organizations(id) on delete set null,
  criada_por uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  constraint agencia_empresas_empresa_unica unique (organization_id),
  constraint agencia_empresas_nao_e_ela_mesma check (agencia_id <> organization_id)
);
create index if not exists agencia_empresas_da_agencia on public.agencia_empresas (agencia_id, created_at desc);
comment on table public.agencia_empresas is
  'Nautilus 6.10: a empresa (organization_id) foi criada pela agência (agencia_id) a partir do modelo (modelo_id). Escrita só pelas funções da agência.';

alter table public.agencia_empresas enable row level security;
revoke all on table public.agencia_empresas from anon, authenticated;
grant select on table public.agencia_empresas to authenticated;
grant all on table public.agencia_empresas to service_role;

-- As agências de que a pessoa é admin de verdade (não por vínculo de agência,
-- nem provisório). É o recorte do painel e da policy.
create or replace function public.fn_agencias_que_administro()
returns setof uuid
language sql stable security definer
set search_path = public, pg_temp
as $$
  select uo.organization_id
    from public.user_organizations uo
    join public.organizations o on o.id = uo.organization_id
   where uo.user_id = auth.uid()
     and uo.revoked_at is null
     and uo.role = 'admin'
     and not uo.via_agencia
     and not uo.provisional_until_handover
     and o.e_agencia
$$;
revoke execute on function public.fn_agencias_que_administro() from public, anon;
grant execute on function public.fn_agencias_que_administro() to authenticated, service_role;

drop policy if exists agencia_empresas_select on public.agencia_empresas;
create policy agencia_empresas_select on public.agencia_empresas
  for select to authenticated
  using (
    agencia_id in (select public.fn_agencias_que_administro())
    or organization_id in (select public.fn_user_org_ids())
  );

-- Vínculo de agência nasce só pelo servidor, como o provisório.
create or replace function public.fn_via_agencia_so_pelo_servidor()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if current_user not in ('authenticated', 'anon') or not new.via_agencia then
    return new;
  end if;
  if tg_op = 'INSERT' or not old.via_agencia or new.organization_id is distinct from old.organization_id then
    raise exception 'via_agencia_so_pelo_servidor'
      using errcode = '42501',
            detail = 'Vínculo de agência nasce só pelas funções da agência, nunca pela sessão.';
  end if;
  return new;
end;
$$;
revoke execute on function public.fn_via_agencia_so_pelo_servidor() from public, anon, authenticated;

drop trigger if exists trg_via_agencia_so_pelo_servidor on public.user_organizations;
create trigger trg_via_agencia_so_pelo_servidor
  before insert or update of via_agencia, organization_id
  on public.user_organizations
  for each row execute function public.fn_via_agencia_so_pelo_servidor();

-- O teto de pessoas, agora sem contar quem é da agência (decisão do Vinicius em
-- 03/11/2026). O resto é o corpo de antes.
create or replace function public.fn_trava_assentos_do_plano()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_limite integer;
  v_em_uso integer;
begin
  if new.revoked_at is not null or new.provisional_until_handover or new.via_agencia then
    return new;
  end if;
  if tg_op = 'UPDATE' then
    if old.revoked_at is null
       and not old.provisional_until_handover
       and not old.via_agencia
       and new.organization_id is not distinct from old.organization_id then
      return new;
    end if;
  end if;

  v_limite := public.fn_limite_do_plano(new.organization_id, 'assentos');
  if v_limite is null then
    return new;
  end if;

  perform pg_advisory_xact_lock(hashtextextended(new.organization_id::text, 2282));

  select count(*) into v_em_uso
    from public.user_organizations uo
   where uo.organization_id = new.organization_id
     and uo.revoked_at is null
     and not uo.provisional_until_handover
     and not uo.via_agencia
     and uo.user_id <> new.user_id;

  if v_em_uso >= v_limite then
    raise exception 'limite_do_plano:assentos:%', v_limite
      using errcode = 'PT402',
            detail = jsonb_build_object('recurso', 'assentos', 'limite', v_limite, 'em_uso', v_em_uso)::text;
  end if;
  return new;
end;
$$;
revoke execute on function public.fn_trava_assentos_do_plano() from public, anon, authenticated;

drop trigger if exists trg_trava_assentos_do_plano on public.user_organizations;
create trigger trg_trava_assentos_do_plano
  before insert or update of revoked_at, provisional_until_handover, organization_id, via_agencia
  on public.user_organizations
  for each row execute function public.fn_trava_assentos_do_plano();

-- A agência cria a empresa do cliente. A cópia do modelo acontece depois, no
-- servidor; se ela falhar, o servidor apaga a empresa (tudo cai em cascata).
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

-- Outra pessoa admin da agência entra numa empresa da agência.
create or replace function public.fn_agencia_entrar(p_actor uuid, p_empresa uuid)
returns jsonb
language plpgsql security definer
set search_path = public, pg_temp
as $$
declare
  m public.user_organizations%rowtype;
begin
  if not exists (
    select 1 from public.agencia_empresas ae
      join public.user_organizations uo on uo.organization_id = ae.agencia_id
      join public.organizations o on o.id = ae.agencia_id
     where ae.organization_id = p_empresa and uo.user_id = p_actor
       and uo.revoked_at is null and uo.role = 'admin'
       and not uo.via_agencia and not uo.provisional_until_handover
       and o.e_agencia
  ) then
    raise exception 'agencia_required' using errcode = '42501';
  end if;

  select * into m from public.user_organizations
   where organization_id = p_empresa and user_id = p_actor;
  if found and m.revoked_at is null then
    return jsonb_build_object('id', m.id, 'changed', false);
  end if;
  if found then
    update public.user_organizations
       set role = 'admin', revoked_at = null, accepted_at = now(), via_agencia = true, updated_at = now()
     where id = m.id;
  else
    insert into public.user_organizations(organization_id, user_id, role, accepted_at, interface_settings, via_agencia)
      values (p_empresa, p_actor, 'admin', now(), '{"preset":"completa"}'::jsonb, true)
      returning * into m;
  end if;
  return jsonb_build_object('id', m.id, 'changed', true);
end $$;
revoke execute on function public.fn_agencia_entrar(uuid, uuid) from public, anon, authenticated;
grant execute on function public.fn_agencia_entrar(uuid, uuid) to service_role;

-- O dono (admin que não é da agência) tira a agência da empresa.
create or replace function public.fn_empresa_remover_agencia(p_actor uuid, p_empresa uuid)
returns jsonb
language plpgsql security definer
set search_path = public, pg_temp
as $$
declare
  v_vinculos integer;
  v_agencia uuid;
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
  update public.user_organizations
     set revoked_at = now(), updated_at = now()
   where organization_id = p_empresa and via_agencia and revoked_at is null;
  get diagnostics v_vinculos = row_count;
  return jsonb_build_object('agencia_id', v_agencia, 'vinculos_encerrados', v_vinculos);
end $$;
revoke execute on function public.fn_empresa_remover_agencia(uuid, uuid) from public, anon, authenticated;
grant execute on function public.fn_empresa_remover_agencia(uuid, uuid) to service_role;

notify pgrst, 'reload schema';
