-- manifest: O atendente deixa de gravar pela sessão o total e o percentual de comissão do item da comanda (o banco refaz a conta das rotas) e de encerrar demanda fora de fn_demanda_encerrar (a sessão só lê demandas), e o estorno da comanda só vira comissão da própria empresa. Resíduos da auditoria de segurança de 04/11/2026. Idempotente.

-- ---- valores da comanda e demanda pelo servidor (migration 9942) ----
-- Três portas que a sessão ainda tinha e que nenhuma rota usa:
--
-- 1. O item da comanda chegava com o total e o percentual de comissão que a sessão
--    mandasse. A finalização confia nos dois (soma o total e comissiona sobre ele),
--    então o atendente fixava o próprio prêmio. Toda rota que grava item calcula o
--    total pela linha e o percentual pela regra em vigor; o banco passa a fazer a
--    mesma conta quando quem grava é a sessão, e o valor mandado deixa de valer.
-- 2. O estorno virava a comissão de todo item que apontasse para a comanda, sem
--    olhar a empresa do item nem a da comissão.
-- 3. A demanda tinha regra de escrita para o atendente, e um UPDATE direto a
--    encerrava sem desfecho registrado. Toda escrita legítima vem da chave de
--    serviço ou de função do servidor (`fn_demanda_encerrar`, abertura e
--    fechamento por gatilho), então a sessão passa a só ler.

-- O estorno alcança só a comanda, a comissão e o item da própria empresa.
create or replace function public.fn_estornar_comanda(p_org uuid, p_sale uuid, p_motivo text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  -- `record` e NÃO `%rowtype`, por D7 da ADR-0002 (medido: `%rowtype` contra
  -- tabela do módulo ausente faz a CRIAÇÃO da função falhar).
  v_sale   record;
  v_orig   record;
  v_novo   uuid;
begin
  if auth.uid() is null or not public.fn_role_at_least(p_org, 'manager') then
    raise exception 'estorno_forbidden' using errcode = '42501';
  end if;
  if to_regclass('public.sales') is null then
    raise exception 'modulo_nao_instalado' using errcode = 'P0001',
      hint = 'O módulo financeiro não está instalado nesta instalação.';
  end if;

  select * into v_sale from public.sales
   where id = p_sale and organization_id = p_org for update;
  if not found then raise exception 'comanda_nao_encontrada' using errcode = 'P0002'; end if;
  if v_sale.status <> 'finalized' then
    raise exception 'comanda_nao_finalizada' using errcode = '22023';
  end if;
  if v_sale.reversed_at is not null then
    return jsonb_build_object('sale_id', v_sale.id, 'ja_estornada', true);
  end if;

  update public.sales set reversed_at = now(), reverse_reason = p_motivo
   where id = p_sale and organization_id = p_org;

  -- O contra-lançamento de cada entrada da comanda. A original NÃO é tocada:
  -- ela está paga e é imutável.
  for v_orig in
    select * from public.financial_entries
     where sale_id = p_sale and organization_id = p_org and origin = 'sale'
  loop
    insert into public.financial_entries
      (organization_id, account_id, account_plan_id, sale_id, direction, amount_cents,
       currency, description, status, paid_at, origin, reverses_entry_id, created_by_user_id)
    values (
      p_org, v_orig.account_id, v_orig.account_plan_id, p_sale,
      case when v_orig.direction = 'in' then 'out' else 'in' end,
      v_orig.amount_cents, v_orig.currency,
      format('Estorno da comanda #%s', v_sale.number), 'paid', now(), 'reversal',
      v_orig.id, auth.uid()
    )
    returning id into v_novo;
  end loop;

  -- A comissão vira 'reversed', não some. Só a da própria empresa: um item de
  -- outra empresa que aponte para esta comanda (linha antiga de clone) não leva
  -- junto a comissão de quem não é daqui.
  update public.commissions c
     set status = 'reversed', reversed_at = now()
    from public.sale_items i
   where c.sale_item_id = i.id and i.sale_id = p_sale
     and i.organization_id = p_org and c.organization_id = p_org
     and c.status <> 'reversed';

  -- E o ponto de fidelidade volta como movimento NEGATIVO, nunca apagando o
  -- ganho: o livro-razão conta as duas coisas.
  insert into public.loyalty_ledger
    (organization_id, contact_id, points, reason, sale_id, idempotency_key, created_by_user_id)
  select p_org, v_sale.contact_id, -l.points, 'Estorno da comanda', p_sale,
         format('reversal:%s', p_sale), auth.uid()
    from public.loyalty_ledger l
   where l.sale_id = p_sale and l.organization_id = p_org and l.points > 0
     and v_sale.contact_id is not null
  on conflict do nothing;

  return jsonb_build_object('sale_id', v_sale.id, 'estornada', true);
end $$;
revoke execute on function public.fn_estornar_comanda(uuid, uuid, text) from public, anon;
grant execute on function public.fn_estornar_comanda(uuid, uuid, text) to authenticated;

-- O total do item é a conta da linha (`totalDoItem`) e o percentual é o da regra em
-- vigor, na ordem de `percentualDaComissao`: pessoa e serviço, só a pessoa, só o
-- serviço, senão zero. Vale para a sessão; a chave de serviço e as funções do
-- servidor gravam o que calcularam. A regra é lida com a sessão, como a rota lê.
create or replace function public.fn_item_da_comanda_valores_do_servidor()
returns trigger language plpgsql security invoker set search_path = '' as $f$
begin
  if current_user not in ('authenticated', 'anon') then
    return new;
  end if;
  new.total_cents := greatest(new.quantity::bigint * new.unit_price_cents - new.discount_cents, 0);
  new.commission_percent := coalesce(
    (select max(r.percent) from public.commission_rules r
      where r.organization_id = new.organization_id and r.is_active
        and r.attendant_user_id = new.attendant_user_id and r.event_type_id = new.event_type_id),
    (select max(r.percent) from public.commission_rules r
      where r.organization_id = new.organization_id and r.is_active
        and r.attendant_user_id = new.attendant_user_id and r.event_type_id is null),
    (select max(r.percent) from public.commission_rules r
      where r.organization_id = new.organization_id and r.is_active
        and r.event_type_id = new.event_type_id and r.attendant_user_id is null),
    0);
  return new;
end $f$;
revoke execute on function public.fn_item_da_comanda_valores_do_servidor() from public, anon, authenticated;

-- As tabelas da comanda nascem na instalação do módulo: o gatilho entra aqui, que
-- roda no fim de toda provisão, inclusive onde o módulo já estava instalado.
create or replace function public.fn_financeiro_valores_do_servidor()
returns void language plpgsql set search_path = public as $f$
begin
  if to_regclass('public.sale_items') is not null then
    drop trigger if exists trg_item_da_comanda_valores_do_servidor on public.sale_items;
    create trigger trg_item_da_comanda_valores_do_servidor
      before insert or update on public.sale_items
      for each row execute function public.fn_item_da_comanda_valores_do_servidor();
  end if;
end $f$;
revoke execute on function public.fn_financeiro_valores_do_servidor() from public, anon, authenticated, service_role;

-- O corpo da 9933 com uma mudança só: a demanda perde a regra de escrita da sessão.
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

  -- Demanda: a sessão só lê. Abrir, marcar o próximo passo e encerrar são do
  -- servidor, e o encerramento passa por `fn_demanda_encerrar`, que registra o
  -- desfecho. Sem regra de escrita, o UPDATE e o DELETE da sessão não alcançam
  -- linha, e o INSERT é recusado pela RLS.
  if to_regclass('public.demandas') is not null then
    foreach t in array array['demandas'] loop
      execute format('drop policy if exists tenant_isolation_%I_all on public.%I', t, t);
      execute format('drop policy if exists tenant_isolation_%I_read on public.%I', t, t);
      execute format('drop policy if exists tenant_isolation_%I_write on public.%I', t, t);
      execute format('create policy tenant_isolation_%I_read on public.%I for select using (organization_id in (select public.fn_user_org_ids()) or public.fn_is_platform_admin())', t, t);
    end loop;
  end if;
end $f$;
revoke execute on function public.fn_financeiro_aplicar_papeis() from public, anon, authenticated, service_role;

create or replace function public.fn_proteger_modulo_provisionado()
returns void language plpgsql set search_path = public as $f$
begin
  perform public.fn_proteger_tabelas_de_organizacao();
  perform public.fn_financeiro_aplicar_papeis();
  perform public.fn_financeiro_amarrar_empresa();
  perform public.fn_financeiro_valores_do_servidor();
  perform public.fn_aplicar_travas_de_suporte();
  perform public.fn_aplicar_mfa_provada();
end $f$;
revoke execute on function public.fn_proteger_modulo_provisionado() from public, anon, authenticated, service_role;

do $$ begin
  perform public.fn_financeiro_aplicar_papeis();
  perform public.fn_financeiro_valores_do_servidor();
end $$;
-- ---- fim: valores da comanda e demanda pelo servidor (migration 9942) ----
