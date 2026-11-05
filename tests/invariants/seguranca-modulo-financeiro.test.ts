import { beforeAll, describe, expect, it } from "vitest";

import { GOV_AGENT_A, GOV_ORG, GOV_VIEWER, lastLine, seedGov, sql, writeCountAs } from "./gov-helpers";

/**
 * A COMANDA COBRA PAPEL DEPOIS DE PROVISIONADA (migration 9929).
 *
 * As tabelas da comanda nascem em `fn_financeiro_provisionar`, que recria a policy
 * antiga. A regra mora em `fn_financeiro_aplicar_papeis`, chamada por
 * `fn_proteger_modulo_provisionado` no fim da provisão: este arquivo provisiona de
 * verdade para provar que ela vale em quem instala o módulo depois da migration.
 */
const CONTA = "eeeeeeee-1111-4000-8000-000000000001";
const ABERTA = "eeeeeeee-2222-4000-8000-000000000001";
const FECHADA = "eeeeeeee-2222-4000-8000-000000000002";
const ITEM = "eeeeeeee-3333-4000-8000-000000000001";

function recusa(userId: string, dml: string): string {
  try {
    return String(writeCountAs(userId, dml));
  } catch (err) {
    return String((err as { stderr?: string }).stderr ?? err);
  }
}

beforeAll(() => {
  seedGov();
  sql(`
    select public.fn_financeiro_provisionar();
    insert into public.financial_accounts(id, organization_id, name) values ('${CONTA}', '${GOV_ORG}', 'Caixa');
    insert into public.sales(id, organization_id, number, status) values ('${ABERTA}', '${GOV_ORG}', 1, 'open');
    insert into public.sales(id, organization_id, number, status, finalized_at, cancelled_at)
      values ('${FECHADA}', '${GOV_ORG}', 2, 'cancelled', null, now());
    insert into public.sale_items(id, organization_id, sale_id, description, unit_price_cents, total_cents)
      values ('${ITEM}', '${GOV_ORG}', '${ABERTA}', 'item', 100, 100);
  `);
});

describe("comanda depois de provisionada", () => {
  it("papel de leitura não apaga nem altera comanda ou item", () => {
    expect(recusa(GOV_VIEWER, `delete from public.sales where id = '${ABERTA}'`)).toContain("permission denied");
    expect(writeCountAs(GOV_VIEWER, `update public.sales set notes = 'x' where id = '${ABERTA}'`)).toBe(0);
    expect(writeCountAs(GOV_VIEWER, `delete from public.sale_items where id = '${ITEM}'`)).toBe(0);
  });

  it("atendente edita e cancela comanda aberta, e não finaliza pela sessão", () => {
    expect(writeCountAs(GOV_AGENT_A, `update public.sales set notes = 'x' where id = '${ABERTA}'`)).toBe(1);
    expect(recusa(GOV_AGENT_A, `update public.sales set status = 'finalized' where id = '${ABERTA}'`)).toContain(
      "comanda_estado_so_pelo_servidor",
    );
  });

  it("comanda que não está aberta não muda pela sessão", () => {
    expect(recusa(GOV_AGENT_A, `update public.sales set status = 'open' where id = '${FECHADA}'`)).toContain(
      "comanda_estado_so_pelo_servidor",
    );
  });

  it("item só entra em comanda aberta", () => {
    expect(
      writeCountAs(
        GOV_AGENT_A,
        `insert into public.sale_items(organization_id, sale_id, description, unit_price_cents, total_cents)
         values ('${GOV_ORG}', '${ABERTA}', 'novo', 50, 50)`,
      ),
    ).toBe(1);
    expect(
      recusa(
        GOV_AGENT_A,
        `insert into public.sale_items(organization_id, sale_id, description, unit_price_cents, total_cents)
         values ('${GOV_ORG}', '${FECHADA}', 'novo', 50, 50)`,
      ),
    ).toContain("item_so_em_comanda_aberta");
  });

  it("comissão e fidelidade ficam sem escrita de sessão", () => {
    for (const t of ["commissions", "loyalty_ledger"]) {
      const out = sql(`select has_table_privilege('authenticated', 'public.${t}', 'insert,update,delete')::text;`);
      expect(lastLine(out), t).toBe("false");
    }
  });

  it("a provisão nova não devolve a policy antiga", () => {
    const antigas = sql(`
      select coalesce(string_agg(policyname, ','), '') from pg_policies
       where schemaname = 'public' and policyname in
         ('tenant_isolation_sales_write', 'tenant_isolation_commissions_write', 'tenant_isolation_loyalty_ledger_write');
    `);
    expect(antigas.trim()).toBe("");
  });

  it("as tabelas do módulo ganham a policy do segundo fator", () => {
    const faltam = sql(`
      select coalesce(string_agg(t, ','), '') from unnest(array['sales', 'sale_items', 'commissions', 'commission_rules', 'loyalty_ledger']) t
       where not exists (select 1 from pg_policies p where p.schemaname = 'public' and p.tablename = t and p.policyname = 'mfa_provada');
    `);
    expect(faltam.trim()).toBe("");
  });
});
