-- manifest: Identidade entre empresas: a loja Nuvemshop fica numa empresa só (dedupe que preserva a linha ativa mais antiga e índice único) e só o servidor grava store_metadata; a página do Facebook do Lead Ads e a sessão de voz só são gravadas pelo servidor, que prova a posse; abaixo de gerente a atividade do negócio só leva o próprio autor; apagar a agência, que já encerrava os vínculos dela nas clientes, revoga também os tokens dessas pessoas lá e os convites pendentes para gente da agência; convite de admin para quem não é da agência fica. Idempotente.
-- ---- identidade entre empresas: vínculos que só o servidor prova (migration 9956) ----
--
-- 1. A loja da Nuvemshop decide para qual empresa vão os pedidos, os eventos e
--    os três pedidos de LGPD da loja. Ela precisa estar numa empresa só, e só o
--    retorno da autorização da loja (servidor) grava o id dela.
--
--    Antes do índice, as repetições: fica com a loja a empresa com a integração
--    ligada e, entre essas, a que ligou primeiro. As outras linhas continuam
--    gravadas (token e histórico), com o id movido para `store_id_em_conflito`
--    e a integração desligada; nada é apagado.
with repetidas as (
  select id,
         row_number() over (
           partition by store_metadata->>'store_id'
           order by (status = 'disconnected'), created_at, id
         ) as ordem
    from public.tenant_integrations
   where provider = 'nuvemshop'
     and store_metadata->>'store_id' is not null
)
update public.tenant_integrations t
   set store_metadata = (t.store_metadata - 'store_id')
                        || jsonb_build_object('store_id_em_conflito', t.store_metadata->>'store_id'),
       status = 'disconnected',
       status_reason = 'loja_ligada_a_outra_empresa',
       updated_at = now()
  from repetidas r
 where r.id = t.id
   and r.ordem > 1;

create unique index if not exists tenant_integrations_loja_nuvemshop_uk
  on public.tenant_integrations ((store_metadata->>'store_id'))
  where provider = 'nuvemshop' and store_metadata->>'store_id' is not null;

-- `current_user`, e não `auth.uid()`, como na 9947: as funções `security
-- definer` rodam como dono e passam, e o service role do servidor também.
create or replace function public.fn_loja_da_integracao_so_pelo_servidor()
returns trigger language plpgsql security invoker set search_path = '' as $$
begin
  if current_user not in ('authenticated', 'anon') then return new; end if;
  if tg_op = 'INSERT' then
    if new.store_metadata is distinct from '{}'::jsonb then
      raise exception 'loja_da_integracao_so_pelo_servidor' using errcode = '42501';
    end if;
  elsif new.store_metadata is distinct from old.store_metadata then
    raise exception 'loja_da_integracao_so_pelo_servidor' using errcode = '42501';
  end if;
  return new;
end $$;
revoke execute on function public.fn_loja_da_integracao_so_pelo_servidor() from public, anon, authenticated;
drop trigger if exists trg_loja_da_integracao_so_pelo_servidor on public.tenant_integrations;
create trigger trg_loja_da_integracao_so_pelo_servidor
  before insert or update on public.tenant_integrations
  for each row execute function public.fn_loja_da_integracao_so_pelo_servidor();

-- 2. A página do Facebook escolhe a empresa de cada formulário do Lead Ads. Só
--    o servidor a liga, depois de perguntar à Meta, com a conexão da própria
--    empresa, se ela tem acesso à página. A tela pode desligar (gravar nulo).
create or replace function public.fn_pagina_do_lead_ads_so_pelo_servidor()
returns trigger language plpgsql security invoker set search_path = '' as $$
begin
  if current_user not in ('authenticated', 'anon') then return new; end if;
  if new.meta_page_id is not null
     and (tg_op = 'INSERT' or new.meta_page_id is distinct from old.meta_page_id) then
    raise exception 'pagina_do_lead_ads_so_pelo_servidor' using errcode = '42501';
  end if;
  return new;
end $$;
revoke execute on function public.fn_pagina_do_lead_ads_so_pelo_servidor() from public, anon, authenticated;
drop trigger if exists trg_pagina_do_lead_ads_so_pelo_servidor on public.webhook_sources;
create trigger trg_pagina_do_lead_ads_so_pelo_servidor
  before insert or update on public.webhook_sources
  for each row execute function public.fn_pagina_do_lead_ads_so_pelo_servidor();

-- 3. O id da sessão no serviço de voz escolhe o aparelho que liga, recebe e é
--    desligado. Só a rota de pareamento (servidor) grava; a tela pode limpar.
create or replace function public.fn_sessao_de_voz_so_pelo_servidor()
returns trigger language plpgsql security invoker set search_path = '' as $$
begin
  if current_user not in ('authenticated', 'anon') then return new; end if;
  if new.wacalls_session_id is not null
     and (tg_op = 'INSERT' or new.wacalls_session_id is distinct from old.wacalls_session_id) then
    raise exception 'sessao_de_voz_so_pelo_servidor' using errcode = '42501';
  end if;
  return new;
end $$;
revoke execute on function public.fn_sessao_de_voz_so_pelo_servidor() from public, anon, authenticated;
drop trigger if exists trg_sessao_de_voz_so_pelo_servidor on public.channel_sessions;
create trigger trg_sessao_de_voz_so_pelo_servidor
  before insert or update on public.channel_sessions
  for each row execute function public.fn_sessao_de_voz_so_pelo_servidor();

-- 4. Quem fez a atividade do negócio. Abaixo de gerente, a sessão só grava a
--    própria pessoa (ou nenhuma); gerente e admin seguem podendo registrar em
--    nome de outra pessoa da equipe.
create or replace function public.fn_autor_da_atividade_e_quem_grava()
returns trigger language plpgsql security invoker set search_path = '' as $$
begin
  if current_user not in ('authenticated', 'anon') then return new; end if;
  if new.performed_by_user_id is null or new.performed_by_user_id = auth.uid() then return new; end if;
  if tg_op = 'UPDATE' and new.performed_by_user_id is not distinct from old.performed_by_user_id then
    return new;
  end if;
  if public.fn_role_at_least(new.organization_id, 'manager') then return new; end if;
  raise exception 'autor_da_atividade_e_quem_grava' using errcode = '42501';
end $$;
revoke execute on function public.fn_autor_da_atividade_e_quem_grava() from public, anon, authenticated;
drop trigger if exists trg_autor_da_atividade_e_quem_grava on public.crm_lead_activities;
create trigger trg_autor_da_atividade_e_quem_grava
  before insert or update on public.crm_lead_activities
  for each row execute function public.fn_autor_da_atividade_e_quem_grava();

-- 5. A agência dá à equipe dela um vínculo de admin em cada empresa cliente
--    (`via_agencia`). Apagar a agência já encerra esses vínculos (gatilho da
--    9945, antes da cascata), mas os tokens de API e os convites pendentes
--    continuavam valendo. Corpo inteiro da função da 9945, com o que falta:
--
--    - tokens: caem os tokens de API que as pessoas do vínculo via agência
--      criaram na cliente;
--    - convites pendentes na cliente (decisão do dono do produto):
--      * para pessoa da agência, caem, quem quer que tenha mandado. Pessoa da
--        agência é quem tem e-mail de membro ativo da empresa da agência, ou de
--        quem tinha vínculo via agência na cliente;
--      * de admin para quem NÃO é da agência ficam, mesmo mandados pela
--        agência, para a cliente não ficar sem nenhum admin;
--      * os outros mandados por pessoa da agência caem, como na remoção da
--        agência pelo dono (`fn_empresa_remover_agencia`).
--
--    Roda antes da cascata, enquanto a agência, os membros dela e a ligação
--    ainda existem.
create or replace function public.fn_agencia_apagada_encerra_vinculos()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_vinculo record;
  v_cliente uuid;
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
    update public.api_tokens
       set revoked_at = now(), updated_at = now()
     where organization_id = v_vinculo.organization_id
       and created_by = v_vinculo.user_id
       and revoked_at is null;
  end loop;

  for v_cliente in
    select ae.organization_id from public.agencia_empresas ae where ae.agencia_id = old.id
  loop
    with da_agencia as (
      select uo.user_id
        from public.user_organizations uo
       where (uo.organization_id = old.id and uo.revoked_at is null)
          or (uo.organization_id = v_cliente and uo.via_agencia)
    ),
    emails_da_agencia as (
      select lower(u.email) as email
        from auth.users u join da_agencia d on d.user_id = u.id
       where u.email is not null
    )
    update public.team_invites ti
       set revoked_at = now(), updated_at = now()
     where ti.organization_id = v_cliente
       and ti.accepted_at is null
       and ti.revoked_at is null
       and (
         lower(ti.email) in (select e.email from emails_da_agencia e)
         or (ti.role <> 'admin'
             and ti.invited_by in (select d.user_id from da_agencia d))
       );
  end loop;
  return old;
end $$;
revoke execute on function public.fn_agencia_apagada_encerra_vinculos() from public, anon, authenticated;
-- ---- fim: identidade entre empresas: vínculos que só o servidor prova (migration 9956) ----
