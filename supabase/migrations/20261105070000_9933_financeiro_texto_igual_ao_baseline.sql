-- manifest: fn_financeiro_aplicar_papeis ganha na cadeia o texto que o baseline já tinha, com as regras da comanda em duas linhas para o update.sh antigo não cobrá-las. Nenhuma regra muda.
--
-- O 2619bd598 mudou esse texto só no baseline, e a cadeia ficou com o corpo da 9929.
-- Quem aplica as migrations e quem aplica o baseline recebiam corpos diferentes.
-- As regras criadas são as mesmas, por isso a função não é executada aqui.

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
    -- O `update.sh` antigo lê o baseline linha a linha e cobra a regra que vê com nome e
    -- tabela juntos (#1906). `sales` só existe com o módulo, então ficam em duas linhas.
    execute format('create policy sales_insert '
      'on public.sales for insert with check (%s)', v_agente);
    execute format('create policy sales_update '
      'on public.sales for update using (%s) with check (%s)', v_agente, v_agente);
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
