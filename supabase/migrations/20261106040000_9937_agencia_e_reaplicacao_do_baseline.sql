-- manifest: O vínculo de agência ganha limites no banco: quem o dono revogou não volta sozinho pelo painel, quem deixa de ser admin ativo da agência perde os vínculos nas empresas dos clientes, e quem entrou pela agência não age sobre admin que não veio dela.
--
-- A reaplicação do baseline também mudou neste lote, mas fora deste arquivo: as
-- cópias e os preenchimentos antigos passam a rodar uma vez só, e isso só existe
-- no `baseline.sql`, porque a cadeia de migrations já roda cada arquivo uma vez.

-- Marca do vínculo que a saída da pessoa da agência encerrou. Separa esse caso do
-- vínculo que alguém revogou: o primeiro volta se ela voltar a ser admin da
-- agência, o segundo só por convite da Equipe. A limpeza roda na execução que cria
-- a coluna, e só nela: rodar de novo desfaria uma reativação feita pelo dono.
do $uma_vez$
begin
  if not exists (
    select 1 from information_schema.columns
     where table_schema = 'public' and table_name = 'user_organizations'
       and column_name = 'encerrado_pela_agencia'
  ) then
    alter table public.user_organizations
      add column encerrado_pela_agencia boolean not null default false;

    update public.user_organizations uo
       set revoked_at = now(), updated_at = now(), encerrado_pela_agencia = true
     where uo.via_agencia
       and uo.revoked_at is null
       and not exists (
         select 1 from public.agencia_empresas ae
           join public.user_organizations a on a.organization_id = ae.agencia_id
          where ae.organization_id = uo.organization_id
            and a.user_id = uo.user_id
            and a.revoked_at is null and a.role = 'admin'
            and not a.via_agencia and not a.provisional_until_handover
       );
  end if;
end $uma_vez$;

comment on column public.user_organizations.via_agencia is
  'Nautilus 6.10: vínculo de alguém da agência dentro da empresa do cliente. Nasce só pelo servidor, não ocupa vaga do plano e fica quando o dono assume; sai quando o dono remove a agência e quando a pessoa deixa de ser admin ativa da agência.';
comment on column public.user_organizations.encerrado_pela_agencia is
  'Nautilus: o vínculo acabou porque a pessoa deixou de ser admin ativa da agência, e não porque alguém a revogou. Só o servidor grava, e a marca cai quando o vínculo volta a valer.';

-- O que a sessão não faz numa linha de vínculo. O papel continua sendo cobrado
-- pelas policies; aqui fica só o limite de quem entrou pela agência, que a policy
-- não enxerga. Quem usa a chave de serviço passa: é o caminho das funções da
-- agência, e o do dono da plataforma quando precisa recuperar uma empresa.
create or replace function public.fn_agencia_limites_do_vinculo()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if current_user in ('authenticated', 'anon') then
    if tg_op = 'INSERT' then
      if new.encerrado_pela_agencia then
        raise exception 'via_agencia_so_pelo_servidor' using errcode = '42501';
      end if;
    elsif tg_op = 'UPDATE' and new.encerrado_pela_agencia is distinct from old.encerrado_pela_agencia then
      raise exception 'via_agencia_so_pelo_servidor' using errcode = '42501';
    end if;

    if tg_op <> 'INSERT' and exists (
      select 1 from public.user_organizations a
       where a.organization_id = old.organization_id
         and a.user_id = auth.uid()
         and a.via_agencia
         and a.revoked_at is null
    ) then
      if old.role = 'admin' and old.revoked_at is null and not old.via_agencia
         and (tg_op = 'DELETE'
              or new.revoked_at is not null
              or new.role <> 'admin'
              or new.user_id is distinct from old.user_id
              or new.organization_id is distinct from old.organization_id
              or (new.provisional_until_handover and not old.provisional_until_handover)) then
        raise exception 'agencia_nao_age_sobre_o_dono' using errcode = '42501';
      end if;
      if tg_op = 'UPDATE' and old.via_agencia and old.revoked_at is not null and new.revoked_at is null then
        raise exception 'agencia_nao_reativa_vinculo_revogado' using errcode = '42501';
      end if;
    end if;
  end if;

  if tg_op = 'DELETE' then
    return old;
  end if;
  if new.revoked_at is null then
    new.encerrado_pela_agencia := false;
  end if;
  return new;
end $$;
revoke execute on function public.fn_agencia_limites_do_vinculo() from public, anon, authenticated;
drop trigger if exists trg_agencia_limites_do_vinculo on public.user_organizations;
create trigger trg_agencia_limites_do_vinculo
  before insert or update or delete on public.user_organizations
  for each row execute function public.fn_agencia_limites_do_vinculo();

-- O acesso pela agência existe porque a pessoa é admin de verdade dela, a mesma
-- condição que `fn_agencia_entrar` cobra. Acabou a condição, acabam os vínculos,
-- venha a mudança da tela de Equipe ou da REST. Desmarcar `e_agencia` não passa por
-- aqui: os vínculos ficam, e isso continua sendo decisão escrita daquela rota.
create or replace function public.fn_agencia_saida_encerra_vinculos()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_vinculo record;
begin
  if not (old.revoked_at is null and old.role = 'admin'
          and not old.via_agencia and not old.provisional_until_handover) then
    return coalesce(new, old);
  end if;
  if tg_op = 'UPDATE' and new.revoked_at is null and new.role = 'admin'
     and not new.via_agencia and not new.provisional_until_handover
     and new.user_id = old.user_id and new.organization_id = old.organization_id then
    return new;
  end if;

  for v_vinculo in
    update public.user_organizations uo
       set revoked_at = now(), updated_at = now(), encerrado_pela_agencia = true
      from public.agencia_empresas ae
     where ae.agencia_id = old.organization_id
       and uo.organization_id = ae.organization_id
       and uo.user_id = old.user_id
       and uo.via_agencia
       and uo.revoked_at is null
    returning uo.id, uo.organization_id
  loop
    insert into public.api_audit_log (organization_id, action, actor_user_id, resource_type, resource_id, metadata, bypassed_rls)
    values (v_vinculo.organization_id, 'agencia.vinculo_encerrado', auth.uid(), 'membership', v_vinculo.id,
            jsonb_build_object('agencia_id', old.organization_id, 'target_user_id', old.user_id, 'motivo', 'saida_da_agencia'), true);
  end loop;
  return coalesce(new, old);
end $$;
revoke execute on function public.fn_agencia_saida_encerra_vinculos() from public, anon, authenticated;
drop trigger if exists trg_agencia_saida_encerra_vinculos on public.user_organizations;
create trigger trg_agencia_saida_encerra_vinculos
  after update of revoked_at, role, via_agencia, provisional_until_handover, user_id, organization_id or delete
  on public.user_organizations
  for each row execute function public.fn_agencia_saida_encerra_vinculos();

-- Apagar a agência leva a ligação em cascata e, sem isto, os vínculos ficariam de
-- pé sem nada que os ligue a ela. Roda antes da cascata, enquanto a ligação existe.
create or replace function public.fn_agencia_apagada_encerra_vinculos()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_vinculo record;
begin
  for v_vinculo in
    update public.user_organizations uo
       set revoked_at = now(), updated_at = now(), encerrado_pela_agencia = true
      from public.agencia_empresas ae
     where ae.agencia_id = old.id
       and uo.organization_id = ae.organization_id
       and uo.via_agencia
       and uo.revoked_at is null
    returning uo.id, uo.organization_id, uo.user_id
  loop
    insert into public.api_audit_log (organization_id, action, actor_user_id, resource_type, resource_id, metadata, bypassed_rls)
    values (v_vinculo.organization_id, 'agencia.vinculo_encerrado', auth.uid(), 'membership', v_vinculo.id,
            jsonb_build_object('agencia_id', old.id, 'target_user_id', v_vinculo.user_id, 'motivo', 'agencia_apagada'), true);
  end loop;
  return old;
end $$;
revoke execute on function public.fn_agencia_apagada_encerra_vinculos() from public, anon, authenticated;
drop trigger if exists trg_agencia_apagada_encerra_vinculos on public.organizations;
create trigger trg_agencia_apagada_encerra_vinculos
  before delete on public.organizations
  for each row execute function public.fn_agencia_apagada_encerra_vinculos();

-- Entrar cria o vínculo de quem ainda não tem, e só reativa o que a saída da
-- agência encerrou. Linha revogada por outro motivo volta por convite da Equipe.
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
    if not (m.via_agencia and m.encerrado_pela_agencia) then
      raise exception 'vinculo_revogado_pelo_dono' using errcode = '42501';
    end if;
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

notify pgrst, 'reload schema';
