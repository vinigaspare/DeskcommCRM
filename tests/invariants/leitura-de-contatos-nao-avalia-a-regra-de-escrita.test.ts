import { beforeAll, describe, expect, it } from "vitest";

import { lastLine, sql, writeCountAs } from "./gov-helpers";

/**
 * A LEITURA DE `contacts` NÃO PAGA A REGRA DE ESCRITA (migration 9977).
 *
 * `tenant_isolation_contacts_write` era `for all`, e `for all` vale também para
 * SELECT: o plano avaliava `fn_role_at_least(organization_id, 'agent')`
 * (`security definer`, não se expande) em CADA contato lido, antes da regra de
 * leitura. O quadro do funil lia o contato de cada card (a busca do telefone,
 * mesmo sem busca) e, numa conta de 42 mil negócios, os funis de 3 mil a 17 mil
 * cards estouravam o `statement_timeout` de 8 s do `authenticated`.
 *
 * Medido no pg15 com uma coluna de 9.325 negócios com contato, como gerente:
 * 1.032 ms antes, 29 ms depois; o quadro inteiro 1.959 ms antes, 41 ms depois.
 *
 * As provas: o PLANO da leitura (a função não aparece), as policies que valem
 * para SELECT, o trio insert/update/delete cobrindo o que o `for all` cobria, e
 * um teto de tempo do quadro com e sem busca.
 *
 * Namespace 9977xxxx (cada invariante roda em banco próprio).
 */

const ORG = "99770000-0000-4000-8000-000000000001";
const OUTRA = "99770000-0000-4000-8000-000000000002";
const GERENTE = "99771111-0000-4000-8000-000000000001";
const AGENTE = "99771111-0000-4000-8000-000000000002";
const OBSERVADOR = "99771111-0000-4000-8000-000000000003";
const FORASTEIRO = "99771111-0000-4000-8000-000000000004";
const PIPE = "99772222-0000-4000-8000-000000000001";
const ETAPA = "99773333-0000-4000-8000-000000000001";
const CONTATO_TESTE = "99774444-0000-4000-8000-999999999999";

/** Cards com contato na coluna: o bastante para o custo por linha aparecer. */
const CARDS = 6000;
/** Teto da coluna como gerente, em ms. Antes da 9977: ~650 ms com 6 mil cards. */
const TETO_MS = 250;

const contato = (i: number) => `99774444-0000-4000-8000-${String(i).padStart(12, "0")}`;

beforeAll(() => {
  sql(`
    insert into public.organizations (id, slug, legal_name, display_name, settings) values
      ('${ORG}', 's9977-contatos', 'S9977', 'S9977', '{}'::jsonb),
      ('${OUTRA}', 's9977-outra', 'S9977 Outra', 'S9977 Outra', '{}'::jsonb)
    on conflict (id) do nothing;
    insert into auth.users (id, email) values
      ('${GERENTE}', 'gerente@s9977.test'), ('${AGENTE}', 'agente@s9977.test'),
      ('${OBSERVADOR}', 'observador@s9977.test'), ('${FORASTEIRO}', 'forasteiro@s9977.test')
    on conflict (id) do nothing;
    insert into public.user_organizations (user_id, organization_id, role) values
      ('${GERENTE}', '${ORG}', 'manager'), ('${AGENTE}', '${ORG}', 'agent'),
      ('${OBSERVADOR}', '${ORG}', 'viewer'), ('${FORASTEIRO}', '${OUTRA}', 'admin')
    on conflict do nothing;
    insert into public.crm_pipelines (id, organization_id, name, slug, settings)
    values ('${PIPE}', '${ORG}', 'Contatos', 's9977-contatos', '{}'::jsonb) on conflict (id) do nothing;
    insert into public.crm_stages (id, organization_id, pipeline_id, name, slug, position)
    values ('${ETAPA}', '${ORG}', '${PIPE}', 'Grande', 'grande', 1000) on conflict (id) do nothing;

    set session_replication_role = replica;
    insert into public.contacts (id, organization_id, name, phone_number)
    select ('99774444-0000-4000-8000-' || lpad(g.i::text, 12, '0'))::uuid, '${ORG}', 'Contato ' || g.i,
           '+55119' || lpad(g.i::text, 8, '0')
      from generate_series(1, ${CARDS}) g(i);
    insert into public.crm_leads (organization_id, pipeline_id, stage_id, contact_id, title, position_in_stage)
    select '${ORG}', '${PIPE}', '${ETAPA}', ('99774444-0000-4000-8000-' || lpad(g.i::text, 12, '0'))::uuid,
           'Negócio ' || g.i, g.i * 1000
      from generate_series(1, ${CARDS}) g(i);
    set session_replication_role = origin;
    analyze public.contacts; analyze public.crm_leads;
  `);
});

function comoUsuario(usuario: string, script: string): string {
  return sql(`
    set role authenticated;
    select set_config('request.jwt.claims', '{"sub":"${usuario}"}', false);
    ${script}
  `);
}

describe("contacts — a leitura não avalia a regra de escrita", () => {
  it("o plano da leitura de contatos não chama fn_role_at_least nem o _full", () => {
    const plano = comoUsuario(
      AGENTE,
      `explain (costs off, verbose) select count(*) from public.contacts
        where organization_id = '${ORG}' and name ilike '%9%';`,
    );
    // Controle positivo: é mesmo o plano com a RLS.
    expect(plano).toContain("fn_user_org_ids");
    expect(plano).not.toContain("fn_role_at_least");
    expect(plano).not.toContain("fn_is_platform_admin_full");
  });

  // Só as permissivas: a restritiva `mfa_provada` vale para todo comando.
  it("nenhuma policy permissiva além da de leitura vale para SELECT", () => {
    const n = lastLine(
      sql(`
        select count(*) from pg_policies
         where schemaname = 'public' and tablename = 'contacts' and permissive = 'PERMISSIVE'
           and cmd in ('ALL', 'SELECT') and policyname <> 'tenant_isolation_contacts_read';
      `),
    );
    expect(n).toBe("0");
  });

  it("a leitura não mudou: membro de qualquer papel lê, quem é de fora não", () => {
    const conta = (u: string) =>
      lastLine(comoUsuario(u, `select count(*) from public.contacts where organization_id = '${ORG}';`));
    expect(conta(GERENTE)).toBe(String(CARDS));
    expect(conta(AGENTE)).toBe(String(CARDS));
    expect(conta(OBSERVADOR)).toBe(String(CARDS));
    expect(conta(FORASTEIRO)).toBe("0");
  });

  it("o trio cobre o que o for all cobria: agent+ grava, viewer e quem é de fora não", () => {
    const existe = () =>
      lastLine(sql(`select count(*) from public.contacts where id = '${CONTATO_TESTE}';`));

    // viewer não cria; quem é de fora não cria
    expect(
      writeCountAs(OBSERVADOR, `insert into public.contacts (id, organization_id, name) values ('${CONTATO_TESTE}', '${ORG}', 'Sonda 9977')`),
    ).toBe(0);
    expect(
      writeCountAs(FORASTEIRO, `insert into public.contacts (id, organization_id, name) values ('${CONTATO_TESTE}', '${ORG}', 'Sonda 9977')`),
    ).toBe(0);
    expect(existe()).toBe("0");

    // agent cria, edita e apaga
    expect(
      writeCountAs(AGENTE, `insert into public.contacts (id, organization_id, name) values ('${CONTATO_TESTE}', '${ORG}', 'Sonda 9977')`),
    ).toBe(1);
    expect(existe()).toBe("1");

    // viewer não edita nem apaga
    expect(writeCountAs(OBSERVADOR, `update public.contacts set name = 'Mexida' where id = '${CONTATO_TESTE}'`)).toBe(0);
    expect(writeCountAs(OBSERVADOR, `delete from public.contacts where id = '${CONTATO_TESTE}'`)).toBe(0);
    expect(existe()).toBe("1");

    expect(writeCountAs(AGENTE, `update public.contacts set name = 'Mexida' where id = '${CONTATO_TESTE}'`)).toBe(1);
    expect(writeCountAs(GERENTE, `delete from public.contacts where id = '${CONTATO_TESTE}'`)).toBe(1);
    expect(existe()).toBe("0");
  });

  it(`a coluna de ${CARDS} cards com contato monta abaixo de ${TETO_MS} ms, com e sem busca`, () => {
    const mede = (filtros: string) => {
      const out = comoUsuario(
        GERENTE,
        `\\timing on
         select length(public.fn_quadro_do_funil('${PIPE}'::uuid, '${filtros}'::jsonb, '{}'::uuid[],
           null, now() - interval '7 days', '${ETAPA}'::uuid, 0, 50, null, null, null)::text);`,
      );
      const t = (out.match(/Time: ([\d.]+) ms/g) ?? []).pop();
      if (!t) throw new Error(`sem tempo na saída: ${out}`);
      return Number(t.replace(/[^\d.]/g, ""));
    };
    mede("{}"); // aquece o cache
    const semBusca = mede("{}");
    const comBusca = mede('{"busca":"negócio 1"}');
    const texto = `sem busca ${semBusca} ms, com busca ${comBusca} ms`;
    expect(semBusca, texto).toBeLessThan(TETO_MS);
    expect(comBusca, texto).toBeLessThan(TETO_MS);
  });
});
