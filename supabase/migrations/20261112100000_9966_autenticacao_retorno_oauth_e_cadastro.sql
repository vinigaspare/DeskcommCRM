-- manifest: Retorno de OAuth reconfere vínculo e papel de quem iniciou (fn_callback_write_allowed) e a empresa do cadastro nasce numa transação sob trava por conta (fn_provisionar_empresa_do_cadastro), as duas só para service_role. Idempotente.
-- ---- autenticação: retorno de OAuth reconfere o vínculo e a empresa do cadastro nasce sob trava (migration 9966) ----
--
-- 1) fn_callback_write_allowed. Os retornos de OAuth (Google Ads, Nuvemshop,
-- Google Agenda, Instagram) chegam sem cookie de sessão e gravam com a chave de
-- serviço. A identidade vem do `state` assinado, emitido quando quem iniciou
-- tinha o papel exigido; o retorno pode chegar minutos depois, e até aqui ele
-- só conferia o acompanhamento de suporte (fn_support_callback_write_allowed),
-- nunca se a pessoa ainda é membro. Esta função exige as duas coisas: a guarda
-- de suporte de antes E, no momento do retorno, vínculo ativo com papel pelo
-- menos `p_papel_minimo`, ou acompanhamento de suporte pleno e válido dessa
-- pessoa nessa empresa. `p_admin_da_plataforma` aceita também o administrador
-- da plataforma com escopo pleno e vínculo ativo de qualquer papel, que é a
-- régua do início da Nuvemshop (podeAdministrarEmpresa). Papel desconhecido
-- não passa. A função antiga fica, para quem ainda a chama.
--
-- 2) fn_provisionar_empresa_do_cadastro. A empresa do cadastro nascia em três
-- idas separadas (ler vínculo, inserir empresa, inserir vínculo), e dois pedidos
-- simultâneos da mesma conta criavam duas empresas. Aqui as três acontecem na
-- mesma transação, sob trava por conta (pg_advisory_xact_lock): o segundo pedido
-- espera o primeiro e encontra o vínculo que ele criou. O nome já chega validado
-- do servidor; o corte no corpo é só o piso.
--
-- As duas são só do servidor (service_role): nenhum papel do PostgREST executa.
create or replace function public.fn_callback_write_allowed(
  p_org uuid,
  p_actor uuid,
  p_session uuid,
  p_papel_minimo text,
  p_admin_da_plataforma boolean default false
)
returns boolean
language sql
stable
security definer
set search_path = public
as $f$
  select p_org is not null
    and p_actor is not null
    and public.fn_support_callback_write_allowed(p_org, p_actor, p_session)
    and (
      exists (
        select 1
          from public.user_organizations m
         where m.user_id = p_actor
           and m.organization_id = p_org
           and m.revoked_at is null
           and (case m.role when 'admin' then 4 when 'manager' then 3 when 'agent' then 2 when 'viewer' then 1 else 0 end)
               >= (case p_papel_minimo when 'admin' then 4 when 'manager' then 3 when 'agent' then 2 when 'viewer' then 1 else 99 end)
      )
      or (
        coalesce(p_admin_da_plataforma, false)
        and exists (
          select 1
            from public.platform_admins p
            join public.user_organizations m
              on m.user_id = p.user_id and m.organization_id = p_org and m.revoked_at is null
           where p.user_id = p_actor
             and p.revoked_at is null
             and p.scope = 'full'
        )
      )
      or exists (
        select 1
          from public.platform_support_sessions s
          join public.platform_admins p on p.user_id = s.actor_user_id and p.revoked_at is null and p.scope = 'full'
          join auth.sessions a on a.id = s.auth_session_id and a.user_id = s.actor_user_id
          join public.organizations o on o.id = s.organization_id and o.status = 'active'
         where s.organization_id = p_org
           and s.actor_user_id = p_actor
           and s.ended_at is null
           and s.access_mode = 'full'
           and s.expires_at > now()
           and (p_session is null or s.auth_session_id = p_session)
           and (a.not_after is null or a.not_after > now())
           and not (
             (p.mfa_required or exists (
               select 1 from auth.mfa_factors f where f.user_id = s.actor_user_id and f.status = 'verified'))
             and coalesce(a.aal::text, 'aal1') <> 'aal2'
           )
      )
    );
$f$;
revoke execute on function public.fn_callback_write_allowed(uuid, uuid, uuid, text, boolean) from public, anon, authenticated;
grant execute on function public.fn_callback_write_allowed(uuid, uuid, uuid, text, boolean) to service_role;

create or replace function public.fn_provisionar_empresa_do_cadastro(
  p_user uuid,
  p_nome text,
  p_slug_base text,
  p_settings jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $f$
declare
  v_org uuid;
  v_slug text;
  v_nome text := left(btrim(coalesce(p_nome, '')), 120);
  v_base text := left(coalesce(nullif(btrim(p_slug_base), ''), 'org'), 32);
begin
  if p_user is null then
    raise exception 'signup provisioning: conta ausente' using errcode = '22023';
  end if;
  if char_length(v_nome) < 2 then
    raise exception 'signup provisioning: nome da empresa inválido' using errcode = '22023';
  end if;

  -- Um provisionamento por conta de cada vez. A trava some com a transação.
  perform pg_advisory_xact_lock(hashtext('provisiona:' || p_user::text));

  select m.organization_id into v_org
    from public.user_organizations m
   where m.user_id = p_user and m.revoked_at is null
   limit 1;
  if v_org is not null then
    return jsonb_build_object('organization_id', v_org, 'provisioned', false);
  end if;

  for v_tentativa in 0..2 loop
    v_slug := case when v_tentativa = 0 then v_base else v_base || '-' || substr(md5(random()::text), 1, 4) end;
    begin
      insert into public.organizations (slug, display_name, legal_name, status, created_by, settings)
      values (v_slug, v_nome, v_nome, 'active', p_user, coalesce(p_settings, '{}'::jsonb))
      returning id into v_org;
      exit;
    exception when unique_violation then
      v_org := null;
    end;
  end loop;
  if v_org is null then
    raise exception 'signup provisioning: slug exhausted after 3 attempts';
  end if;

  insert into public.user_organizations (user_id, organization_id, role, accepted_at)
  values (p_user, v_org, 'admin', now());

  return jsonb_build_object('organization_id', v_org, 'slug', v_slug, 'provisioned', true);
end
$f$;
revoke execute on function public.fn_provisionar_empresa_do_cadastro(uuid, text, text, jsonb) from public, anon, authenticated;
grant execute on function public.fn_provisionar_empresa_do_cadastro(uuid, text, text, jsonb) to service_role;

notify pgrst, 'reload schema';
-- ---- fim: autenticação: retorno de OAuth reconfere o vínculo e a empresa do cadastro nasce sob trava (migration 9966) ----
