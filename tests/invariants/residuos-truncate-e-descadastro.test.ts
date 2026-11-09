import { describe, expect, it } from "vitest";

import { lastLine, sql } from "./gov-helpers";

/**
 * TRUNCATE FORA DA SESSÃO E HASH DO DESCADASTRO (migration 9946).
 *
 * TRUNCATE não passa pela RLS: uma sessão de qualquer empresa esvaziava a tabela de
 * todas. Nenhuma tabela de `public` dá TRUNCATE a anon nem a authenticated, e a que
 * nasce depois também não. O service_role, que é do servidor, segue com o dele. A
 * lista de descadastro de e-mail aceita o hash com chave (`h1:`) e o antigo.
 */
const ORG = "f3000000-0000-4000-8000-00000000000a";

function valor(consulta: string): string {
  return lastLine(sql(consulta));
}

function erro(fn: () => unknown): string {
  try {
    fn();
    return "";
  } catch (err) {
    return String((err as { stderr?: string }).stderr ?? err);
  }
}

describe("TRUNCATE fora da sessão", () => {
  it("nenhuma tabela de public dá TRUNCATE a anon nem a authenticated", () => {
    const comTruncate = valor(`
      select coalesce(string_agg(c.relname || ':' || p.papel, ', ' order by 1), '')
        from pg_class c
       cross join (values ('anon'), ('authenticated')) p(papel)
       where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p')
         and has_table_privilege(p.papel, c.oid, 'TRUNCATE');`);
    expect(comTruncate).toBe("");
  });

  it.each(["contacts", "messages", "crm_leads", "organizations"])(
    "%s: a sessão recebe permission denied ao tentar",
    (tabela) => {
      expect(
        erro(() => sql(`begin; set local role authenticated; truncate public.${tabela}; rollback;`)),
      ).toMatch(/permission denied/i);
    },
  );

  it("tabela criada depois não nasce com TRUNCATE para a sessão", () => {
    const linhas = sql(`
      begin;
      create table public.zz_r9946_nova (id int);
      select 'anon:' || has_table_privilege('anon', 'public.zz_r9946_nova', 'TRUNCATE');
      select 'authenticated:' || has_table_privilege('authenticated', 'public.zz_r9946_nova', 'TRUNCATE');
      select 'select:' || has_table_privilege('authenticated', 'public.zz_r9946_nova', 'SELECT');
      rollback;`);
    expect(linhas).toContain("anon:false");
    expect(linhas).toContain("authenticated:false");
    // O resto do default ACL fica como estava: a RLS é quem decide a leitura.
    expect(linhas).toContain("select:true");
  });

  it("o servidor segue com TRUNCATE onde o contrato pede", () => {
    expect(valor(`select has_table_privilege('service_role', 'public.idempotency_keys', 'TRUNCATE');`)).toBe("t");
  });
});

describe("hash do descadastro de e-mail", () => {
  it("aceita o hash com chave e o antigo, e recusa outro formato", () => {
    const hex = "a".repeat(64);
    sql(`insert into public.organizations (id, slug, legal_name, display_name)
           values ('${ORG}', 'r9946', 'Empresa', 'Empresa') on conflict do nothing;`);
    sql(`insert into public.email_descadastros (organization_id, email_hash, email_mascarado, motivo)
           values ('${ORG}', 'h1:${hex}', 'm…@x.com', 'descadastro'),
                  ('${ORG}', '${"b".repeat(64)}', 'j…@x.com', 'descadastro');`);
    expect(valor(`select count(*) from public.email_descadastros where organization_id = '${ORG}';`)).toBe("2");
    expect(
      erro(() =>
        sql(`insert into public.email_descadastros (organization_id, email_hash, email_mascarado, motivo)
               values ('${ORG}', 'maria@gmail.com', 'm…@x.com', 'descadastro');`),
      ),
    ).toMatch(/email_descadastros_hash_formato/);
  });
});
