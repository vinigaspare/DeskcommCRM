-- manifest: O caixa, a comanda e as demandas passam a cobrar papel também no USING, com policy por operação, e pago, comanda fechada e comissão deixam de ser alteráveis pela sessão. Achados financeiro-rls-for-all-delete e financeiro-maquina-de-estados da auditoria de 04/11/2026.
--
-- DELETE só avalia o USING, e o USING dessas policies `for all` era de simples
-- membro: o papel de leitura apagava lançamento pago e comanda finalizada. O
-- molde é o de honorários (0480). As tabelas da comanda nascem na instalação do
-- módulo, e a provisionadora recria a policy antiga, então a regra mora numa
-- função que `fn_proteger_modulo_provisionado` chama no fim, com guarda de
-- `to_regclass` para quem não tem o módulo.

-- Pago não volta pela sessão, e a origem não muda. Marcar como pago segue pela
-- rota, com papel de atendente. O caminho de dois passos, zerar `paid_at` e depois
-- mudar o valor, é o que a regra de `fn_lancamento_pago_e_imutavel` não via.
create or replace function public.fn_lancamento_estado_so_pelo_servidor()
returns trigger language plpgsql security invoker set search_path = '' as $f$
begin
  if current_user not in ('authenticated', 'anon') then
    return new;
  end if;
  if new.origin is distinct from old.origin
     or ((old.status = 'paid' or old.paid_at is not null)
         and (new.status is distinct from old.status or new.paid_at is distinct from old.paid_at)) then
    raise exception 'lancamento_estado_so_pelo_servidor' using errcode = '42501';
  end if;
  return new;
end $f$;
revoke execute on function public.fn_lancamento_estado_so_pelo_servidor() from public, anon, authenticated;
drop trigger if exists trg_lancamento_estado_so_pelo_servidor on public.financial_entries;
create trigger trg_lancamento_estado_so_pelo_servidor before update on public.financial_entries
  for each row execute function public.fn_lancamento_estado_so_pelo_servidor();

-- A sessão só abre comanda e só cancela comanda aberta. Finalizar e estornar são
-- de `fn_finalizar_comanda` e `fn_estornar_comanda`, que rodam como dono.
create or replace function public.fn_comanda_estado_so_pelo_servidor()
returns trigger language plpgsql security invoker set search_path = '' as $f$
begin
  if current_user not in ('authenticated', 'anon') then
    return new;
  end if;
  if tg_op = 'INSERT' then
    if new.status <> 'open' then
      raise exception 'comanda_estado_so_pelo_servidor' using errcode = '42501';
    end if;
    return new;
  end if;
  if old.status <> 'open' or new.status not in ('open', 'cancelled')
     or new.reversed_at is distinct from old.reversed_at then
    raise exception 'comanda_estado_so_pelo_servidor' using errcode = '42501';
  end if;
  return new;
end $f$;
revoke execute on function public.fn_comanda_estado_so_pelo_servidor() from public, anon, authenticated;

-- Item só entra, muda ou sai de comanda aberta da mesma empresa.
create or replace function public.fn_item_so_em_comanda_aberta()
returns trigger language plpgsql security invoker set search_path = '' as $f$
declare v_status text;
begin
  if current_user not in ('authenticated', 'anon') then
    return coalesce(new, old);
  end if;
  if tg_op = 'UPDATE' and new.sale_id is distinct from old.sale_id then
    raise exception 'item_so_em_comanda_aberta' using errcode = '42501';
  end if;
  select s.status into v_status from public.sales s
   where s.id = coalesce(new.sale_id, old.sale_id)
     and s.organization_id = coalesce(new.organization_id, old.organization_id);
  if v_status is distinct from 'open' then
    raise exception 'item_so_em_comanda_aberta' using errcode = '42501';
  end if;
  return coalesce(new, old);
end $f$;
revoke execute on function public.fn_item_so_em_comanda_aberta() from public, anon, authenticated;

create or replace function public.fn_financeiro_aplicar_papeis()
returns void language plpgsql set search_path = public as $f$
declare
  t text;
  v_agente constant text := $q$public.fn_is_platform_admin_full() or (organization_id in (select public.fn_user_org_ids()) and public.fn_role_at_least(organization_id, 'agent'))$q$;
begin
  -- Catálogo, recorrente e regra de comissão: gerente, o piso das rotas.
  foreach t in array array['financial_accounts', 'payment_methods', 'account_plans', 'recurring_entries', 'commission_rules'] loop
    if to_regclass('public.' || t) is null then continue; end if;
    execute format('drop policy if exists tenant_isolation_%I_write on public.%I', t, t);
    execute format($p$
      create policy tenant_isolation_%I_write on public.%I for all
        using (public.fn_is_platform_admin_full()
          or (organization_id in (select public.fn_user_org_ids())
              and public.fn_role_at_least(organization_id, 'manager')))
        with check (public.fn_is_platform_admin_full()
          or (organization_id in (select public.fn_user_org_ids())
              and public.fn_role_at_least(organization_id, 'manager')))
    $p$, t, t);
  end loop;

  -- A rota apaga com o cliente da sessão e audita mesmo com 0 linhas: o ramo de
  -- plataforma fica.
  drop policy if exists tenant_isolation_financial_entries_write on public.financial_entries;
  drop policy if exists financial_entries_insert on public.financial_entries;
  drop policy if exists financial_entries_update on public.financial_entries;
  drop policy if exists financial_entries_delete on public.financial_entries;
  create policy financial_entries_insert on public.financial_entries for insert
    with check (public.fn_is_platform_admin_full()
      or (organization_id in (select public.fn_user_org_ids())
          and public.fn_role_at_least(organization_id, 'agent') and origin = 'manual'));
  create policy financial_entries_update on public.financial_entries for update
    using (public.fn_is_platform_admin_full()
      or (organization_id in (select public.fn_user_org_ids()) and public.fn_role_at_least(organization_id, 'agent')))
    with check (public.fn_is_platform_admin_full()
      or (organization_id in (select public.fn_user_org_ids()) and public.fn_role_at_least(organization_id, 'agent')));
  create policy financial_entries_delete on public.financial_entries for delete
    using ((public.fn_is_platform_admin_full()
        or (organization_id in (select public.fn_user_org_ids()) and public.fn_role_at_least(organization_id, 'agent')))
      and status = 'pending' and paid_at is null and origin = 'manual');

  if to_regclass('public.sales') is not null then
    -- Por laço, como as outras tabelas do módulo: a provisionadora recria a policy
    -- antiga na mesma transação, e este corpo roda depois dela.
    foreach t in array array['sales'] loop
      execute format('drop policy if exists tenant_isolation_%I_write on public.%I', t, t);
    end loop;
    execute 'drop policy if exists sales_insert on public.sales';
    execute 'drop policy if exists sales_update on public.sales';
    execute format('create policy sales_insert on public.sales for insert with check (%s)', v_agente);
    execute format('create policy sales_update on public.sales for update using (%s) with check (%s)', v_agente, v_agente);
    revoke delete, truncate on table public.sales from authenticated, anon;
    drop trigger if exists trg_comanda_estado_so_pelo_servidor on public.sales;
    create trigger trg_comanda_estado_so_pelo_servidor before insert or update on public.sales
      for each row execute function public.fn_comanda_estado_so_pelo_servidor();
  end if;

  if to_regclass('public.sale_items') is not null then
    foreach t in array array['sale_items'] loop
      execute format('drop policy if exists tenant_isolation_%I_write on public.%I', t, t);
      execute format('create policy tenant_isolation_%I_write on public.%I for all using (%s) with check (%s)', t, t, v_agente, v_agente);
    end loop;
    drop trigger if exists trg_item_so_em_comanda_aberta on public.sale_items;
    create trigger trg_item_so_em_comanda_aberta before insert or update or delete on public.sale_items
      for each row execute function public.fn_item_so_em_comanda_aberta();
  end if;

  -- Comissão e fidelidade só nascem das funções da comanda.
  foreach t in array array['commissions', 'loyalty_ledger'] loop
    if to_regclass('public.' || t) is null then continue; end if;
    execute format('drop policy if exists tenant_isolation_%I_write on public.%I', t, t);
    execute format('revoke insert, update, delete, truncate on table public.%I from authenticated, anon', t);
  end loop;

  if to_regclass('public.demandas') is not null then
    foreach t in array array['demandas'] loop
      execute format('drop policy if exists tenant_isolation_%I_all on public.%I', t, t);
      execute format('drop policy if exists tenant_isolation_%I_read on public.%I', t, t);
      execute format('drop policy if exists tenant_isolation_%I_write on public.%I', t, t);
      execute format('create policy tenant_isolation_%I_read on public.%I for select using (organization_id in (select public.fn_user_org_ids()) or public.fn_is_platform_admin())', t, t);
      execute format('create policy tenant_isolation_%I_write on public.%I for all using (%s) with check (%s)', t, t, v_agente, v_agente);
    end loop;
  end if;
end $f$;
revoke execute on function public.fn_financeiro_aplicar_papeis() from public, anon, authenticated, service_role;

create or replace function public.fn_proteger_modulo_provisionado()
returns void language plpgsql set search_path = public as $f$
begin
  perform public.fn_proteger_tabelas_de_organizacao();
  perform public.fn_financeiro_aplicar_papeis();
  perform public.fn_aplicar_travas_de_suporte();
  perform public.fn_aplicar_mfa_provada();
end $f$;
revoke execute on function public.fn_proteger_modulo_provisionado() from public, anon, authenticated, service_role;

-- Daqui em diante nada cria função: o resto vai ao fim do baseline, depois da varredura de anon.

do $$ begin
  perform public.fn_financeiro_aplicar_papeis();
  perform public.fn_aplicar_travas_de_suporte();
  perform public.fn_aplicar_mfa_provada();
end $$;
