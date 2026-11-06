import { beforeAll, describe, expect, it } from "vitest";

import {
  GOV_ADMIN,
  GOV_AGENT_A,
  GOV_CONTACT_1,
  GOV_MANAGER,
  GOV_ORG,
  GOV_VIEWER,
  lastLine,
  seedGov,
  sql,
  writeCountAs,
} from "./gov-helpers";

/**
 * PAPEL E SEGUNDO FATOR NO BANCO (migrations 9927 a 9930, auditoria de 04/11/2026).
 *
 * As rotas já cobravam papel e fator. A REST, que fala com o JWT da sessão direto,
 * não: quem tinha só a senha e quem tinha papel de leitura gravava e lia ali o que
 * a rota recusava. Cada caso abaixo recusa o caminho e, ao lado, confirma que o
 * caminho legítimo continua aberto, porque policy que fecha tudo também passaria.
 */
const COM_FATOR = "dddddddd-1111-4000-8000-000000000001";
const FATOR = "dddddddd-2222-4000-8000-000000000001";
const SESSAO = "dddddddd-3333-4000-8000-000000000001";
const SESSAO_TOKEN = "dddddddd-3333-4000-8000-000000000002";
const PLATAFORMA = "dddddddd-1111-4000-8000-000000000002";
const FATOR_PLATAFORMA = "dddddddd-2222-4000-8000-000000000002";
const AGENCIA = "dddddddd-1111-4000-8000-000000000003";

/** Roda como `authenticated`, com o aal e a sessão dados. Devolve a última linha. */
function como(userId: string, aal: string, corpo: string, session = SESSAO): string {
  const claims = JSON.stringify({ sub: userId, aal, session_id: session });
  return lastLine(
    sql(`
    set role authenticated;
    select set_config('request.jwt.claims', '${claims}', false);
    ${corpo}
  `),
  );
}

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
    insert into auth.users(id, email) values
      ('${COM_FATOR}', 'fator@invariant.test'),
      ('${PLATAFORMA}', 'plataforma@invariant.test'),
      ('${AGENCIA}', 'agencia@invariant.test')
      on conflict do nothing;
    insert into auth.mfa_factors(id, user_id, status) values
      ('${FATOR}', '${COM_FATOR}', 'verified'),
      ('${FATOR_PLATAFORMA}', '${PLATAFORMA}', 'verified')
      on conflict do nothing;
    insert into public.user_organizations(user_id, organization_id, role) values
      ('${COM_FATOR}', '${GOV_ORG}', 'admin')
      on conflict do nothing;
    insert into public.user_organizations(user_id, organization_id, role, via_agencia) values
      ('${AGENCIA}', '${GOV_ORG}', 'admin', true)
      on conflict do nothing;
    insert into public.platform_admins(user_id, scope, granted_by, reason) values ('${PLATAFORMA}', 'full', '${PLATAFORMA}', 'teste') on conflict do nothing;
  `);
});

describe("segundo fator na REST", () => {
  const contatos = `select count(*) from public.contacts where organization_id = '${GOV_ORG}';`;

  it("aal1 com fator não lê nem grava, e aal2 segue lendo", () => {
    expect(como(COM_FATOR, "aal1", contatos)).toBe("0");
    expect(Number(como(COM_FATOR, "aal2", contatos))).toBeGreaterThan(0);
  });

  it("quem não tem fator não muda em nada", () => {
    expect(Number(como(GOV_ADMIN, "aal1", contatos))).toBeGreaterThan(0);
  });

  it("aal1 com fator não emite token pela REST", () => {
    const out = (() => {
      try {
        return como(
          COM_FATOR,
          "aal1",
          `insert into public.api_tokens(organization_id, created_by, name, prefix, token_hash)
           values ('${GOV_ORG}', '${COM_FATOR}', 'x', 'dsk_x', '\\x00') returning 1;`,
        );
      } catch (err) {
        return String((err as { stderr?: string }).stderr ?? err);
      }
    })();
    expect(out).toContain("row-level security");
  });

  it("a tela de desafio ainda reconhece a pessoa", () => {
    expect(como(COM_FATOR, "aal1", `select count(*) from public.user_organizations where user_id = '${COM_FATOR}';`)).toBe("1");
  });

  it("a sessão registrada do token de uso alcança os dados, e sem registro não", () => {
    sql(`insert into public.sessoes_de_token_de_uso(session_id, user_id, expires_at)
         values ('${SESSAO_TOKEN}', '${COM_FATOR}', now() + interval '1 hour') on conflict do nothing;`);
    expect(Number(como(COM_FATOR, "aal1", contatos, SESSAO_TOKEN))).toBeGreaterThan(0);
    expect(como(COM_FATOR, "aal1", "select public.fn_session_mfa_proven()::text;", SESSAO_TOKEN)).toBe("false");
  });

  it("toda tabela de empresa com privilégio de sessão tem a policy", () => {
    const faltam = sql(`
      select coalesce(string_agg(c.relname, ','), '') from pg_class c
        join pg_namespace n on n.oid = c.relnamespace
       where n.nspname = 'public' and c.relkind = 'r' and c.relrowsecurity
         and exists (select 1 from pg_attribute a where a.attrelid = c.oid and a.attname = 'organization_id' and not a.attisdropped)
         and c.relname <> 'user_organizations'
         and (has_any_column_privilege('authenticated', c.oid, 'select') or has_table_privilege('authenticated', c.oid, 'insert'))
         and not exists (select 1 from pg_policy p where p.polrelid = c.oid and p.polname = 'mfa_provada');
    `);
    expect(faltam.trim()).toBe("");
  });

  it("admin de plataforma com fator só lê outra empresa depois de provar", () => {
    const q = "select public.fn_is_platform_admin()::text;";
    expect(como(PLATAFORMA, "aal1", q)).toBe("false");
    expect(como(PLATAFORMA, "aal2", q)).toBe("true");
    expect(como(PLATAFORMA, "aal1", "select public.fn_tem_papel_de_plataforma()::text;")).toBe("true");
  });

  it("decrypt_cpf recusa sessão sem a prova", () => {
    let erro = "";
    try {
      como(COM_FATOR, "aal1", `select public.decrypt_cpf('${GOV_CONTACT_1}');`);
    } catch (err) {
      erro = String((err as { stderr?: string }).stderr ?? err);
    }
    expect(erro).toContain("mfa_required");
  });
});

describe("marca de agência e anonimização", () => {
  it("quem entrou pela agência não apaga a marca nem a linha", () => {
    expect(
      recusa(AGENCIA, `update public.user_organizations set via_agencia = false where user_id = '${AGENCIA}' and organization_id = '${GOV_ORG}'`),
    ).toContain("via_agencia_so_pelo_servidor");
    expect(
      recusa(AGENCIA, `delete from public.user_organizations where user_id = '${AGENCIA}' and organization_id = '${GOV_ORG}'`),
    ).toContain("via_agencia_so_pelo_servidor");
  });

  it("a marca de anonimizado não muda pela sessão, em nenhum sentido", () => {
    expect(
      recusa(GOV_ADMIN, `update public.contacts set is_anonymized = true where id = '${GOV_CONTACT_1}'`),
    ).toContain("contacts_anonimizacao_so_pelo_servidor");
  });
});

describe("contato por papel", () => {
  it("papel de leitura não grava contato, e atendente segue gravando", () => {
    expect(writeCountAs(GOV_VIEWER, `update public.contacts set name = 'x' where id = '${GOV_CONTACT_1}'`)).toBe(0);
    expect(writeCountAs(GOV_AGENT_A, `update public.contacts set name = 'Contato' where id = '${GOV_CONTACT_1}'`)).toBe(1);
  });

  it("só admin desfaz bloqueio ou recusa", () => {
    sql(`update public.contacts set is_blocked = true, consent = '{"ligacao":{"declined_at":"2026-01-01"}}' where id = '${GOV_CONTACT_1}';`);
    expect(recusa(GOV_MANAGER, `update public.contacts set is_blocked = false where id = '${GOV_CONTACT_1}'`)).toContain("contato_recusa_protegida");
    expect(recusa(GOV_AGENT_A, `update public.contacts set consent = '{}' where id = '${GOV_CONTACT_1}'`)).toContain("contato_recusa_protegida");
    expect(writeCountAs(GOV_ADMIN, `update public.contacts set is_blocked = false, consent = '{}' where id = '${GOV_CONTACT_1}'`)).toBe(1);
  });
});

describe("caixa por operação", () => {
  beforeAll(() => {
    sql(`
      insert into public.financial_accounts(id, organization_id, name)
        values ('dddddddd-4444-4000-8000-000000000001', '${GOV_ORG}', 'Caixa') on conflict do nothing;
      insert into public.financial_entries(id, organization_id, account_id, direction, amount_cents, description, entry_date, status, paid_at)
        values ('dddddddd-5555-4000-8000-000000000001', '${GOV_ORG}', 'dddddddd-4444-4000-8000-000000000001', 'in', 100, 'pago', current_date, 'paid', now()),
               ('dddddddd-5555-4000-8000-000000000002', '${GOV_ORG}', 'dddddddd-4444-4000-8000-000000000001', 'in', 100, 'aberto', current_date, 'pending', null)
        on conflict do nothing;
    `);
  });

  it("papel de leitura não apaga lançamento", () => {
    expect(writeCountAs(GOV_VIEWER, `delete from public.financial_entries where id = 'dddddddd-5555-4000-8000-000000000002'`)).toBe(0);
  });

  it("atendente não apaga nem reabre lançamento pago", () => {
    expect(writeCountAs(GOV_AGENT_A, `delete from public.financial_entries where id = 'dddddddd-5555-4000-8000-000000000001'`)).toBe(0);
    expect(
      recusa(GOV_AGENT_A, `update public.financial_entries set paid_at = null where id = 'dddddddd-5555-4000-8000-000000000001'`),
    ).toContain("lancamento_estado_so_pelo_servidor");
  });

  it("atendente segue marcando como pago e apagando o pendente", () => {
    expect(
      writeCountAs(GOV_AGENT_A, `update public.financial_entries set status = 'paid', paid_at = now() where id = 'dddddddd-5555-4000-8000-000000000002'`),
    ).toBe(1);
  });

  it("papel de leitura não apaga catálogo", () => {
    expect(writeCountAs(GOV_VIEWER, `delete from public.financial_accounts where id = 'dddddddd-4444-4000-8000-000000000001'`)).toBe(0);
  });
});

describe("escrita de servidor", () => {
  const SO_SERVIDOR = [
    "org_memory_entries", "org_memory_versions", "org_memory_pointers", "skill_versions", "skill_pointers",
    "channel_knobs", "llm_calls", "lead_notes", "disclosure_template_versions", "disclosure_template_pointers",
    "promise_table_versions", "promise_table_pointers", "playbook_versions", "playbook_pointers",
    "send_ledger", "pacing_ledger", "outbound_copies", "channel_session_health", "storage_redaction_queue",
  ];

  it("a sessão não tem privilégio de escrita nestas tabelas", () => {
    for (const t of SO_SERVIDOR) {
      const out = sql(`select has_table_privilege('authenticated', 'public.${t}', 'insert,update,delete')::text;`);
      expect(lastLine(out), t).toBe("false");
    }
  });

  it("a fila de remoção fica sem nenhum acesso de sessão", () => {
    expect(lastLine(sql(`select has_table_privilege('authenticated', 'public.storage_redaction_queue', 'select')::text;`))).toBe("false");
  });

  it("papel de leitura não grava lead_checkpoints nem mensagem", () => {
    // Desde a 9935 a sessão só acrescenta resumo, e nem isso com papel de leitura.
    expect(recusa(GOV_VIEWER, `delete from public.lead_checkpoints where organization_id = '${GOV_ORG}'`)).toContain(
      "permission denied",
    );
    expect(
      writeCountAs(GOV_VIEWER, `insert into public.lead_checkpoints (organization_id, contact_id) values ('${GOV_ORG}', '${GOV_CONTACT_1}')`),
    ).toBe(0);
    expect(
      writeCountAs(GOV_VIEWER, `update public.messages set metadata = '{}' where organization_id = '${GOV_ORG}'`),
    ).toBe(0);
  });

  it("número de telefone é de gerente", () => {
    expect(
      recusa(GOV_AGENT_A, `insert into public.phone_numbers(organization_id, number, trunk_endpoint) values ('${GOV_ORG}', '+5500000000111', 't')`),
    ).toBe("0");
    expect(
      writeCountAs(GOV_MANAGER, `insert into public.phone_numbers(organization_id, number, trunk_endpoint) values ('${GOV_ORG}', '+5500000000112', 't')`),
    ).toBe(1);
    expect(
      recusa(GOV_MANAGER, `update public.phone_numbers set number = '+5500000000113' where number = '+5500000000112'`),
    ).toContain("numero_e_tronco_nao_mudam");
  });

  it("auditoria pela sessão não forja ator nem marcador", () => {
    expect(
      recusa(GOV_VIEWER, `insert into public.api_audit_log(organization_id, actor_user_id, action) values ('${GOV_ORG}', '${GOV_ADMIN}', 'x')`),
    ).toBe("0");
  });
});
