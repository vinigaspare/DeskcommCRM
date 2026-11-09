import { readFileSync } from "node:fs";
import { join } from "node:path";

import { beforeAll, describe, expect, it } from "vitest";

import { lastLine, sql } from "./gov-helpers";

/**
 * PONTEIROS ENTRE TABELAS DA EMPRESA, EXCLUSÃO E RESERVAS (migration 9943).
 *
 * A chave estrangeira simples só prova que o id existe, e aceitava o id de outra
 * empresa. Toda chave de uma coluna entre duas tabelas com `organization_id` ganha a
 * conferência, gerada do catálogo. A linha antiga cruzada perde o ponteiro anulável
 * na aplicação, com registro. A exclusão da empresa dona diz o que a prende. A
 * reserva de conta do Instagram sem token é arquivada.
 */
const A = "f2000000-0000-4000-8000-00000000000a";
const B = "f2000000-0000-4000-8000-00000000000b";
const GERENTE_A = "f2000000-1111-4000-8000-00000000000a";
const ADMIN_PLATAFORMA = "f2000000-1111-4000-8000-0000000000ff";

const CANAL_A = "f2000000-2222-4000-8000-00000000000a";
const CANAL_B = "f2000000-2222-4000-8000-00000000000b";
const CONTATO_A = "f2000000-3333-4000-8000-00000000000a";
const CONTATO_B = "f2000000-3333-4000-8000-00000000000b";
const CONTATO_B2 = "f2000000-3333-4000-8000-0000000000b2";
const FUNIL_A = "f2000000-5555-4000-8000-00000000000a";
const FUNIL_B = "f2000000-5555-4000-8000-00000000000b";
const ETAPA_A = "f2000000-6666-4000-8000-00000000000a";
const ETAPA_B = "f2000000-6666-4000-8000-00000000000b";
const TAREFA_ANTIGA = "f2000000-7777-4000-8000-0000000000a1";
const TAREFA_LIMPA = "f2000000-7777-4000-8000-0000000000a2";
const ETAPA_CRUZADA = "f2000000-6666-4000-8000-0000000000a9";
const CONTA_B = "f2000000-8888-4000-8000-00000000000b";

const BASELINE = readFileSync(join(process.cwd(), "supabase", "baseline.sql"), "utf8");
const INICIO =
  "-- ---- ponteiros entre tabelas da empresa, exclusão e reservas (migration 9943) ----";
const FIM =
  "-- ---- fim: ponteiros entre tabelas da empresa, exclusão e reservas (migration 9943) ----";

function blocoDoBaseline(): string {
  const i = BASELINE.lastIndexOf(INICIO);
  const f = BASELINE.indexOf(FIM, i);
  if (i < 0 || f < 0) throw new Error("bloco da 9943 não encontrado no baseline");
  return BASELINE.slice(i, f + FIM.length);
}

function como(usuario: string, corpo: string): string {
  return lastLine(
    sql(`
      set role authenticated;
      select set_config('request.jwt.claims', '{"sub":"${usuario}"}', false);
      ${corpo}
    `),
  );
}

function servidor(corpo: string): string {
  return sql(`set role service_role; ${corpo}`);
}

/** Linha antiga de clone: nasce sem passar pelos gatilhos nem pelas chaves. */
function legado(corpo: string): void {
  sql(`set session_replication_role = replica; ${corpo}`);
}

function erro(fn: () => unknown): string {
  try {
    fn();
    return "";
  } catch (err) {
    return String((err as { stderr?: string }).stderr ?? err);
  }
}

function valor(consulta: string): string {
  return lastLine(sql(consulta));
}

function excluir(org: string, slug: string): string {
  return sql(
    `select public.fn_excluir_organizacao('${org}', '${ADMIN_PLATAFORMA}', '${slug}', 'encerramento de contrato, invariante 9943');`,
  );
}

beforeAll(() => {
  sql(`
    insert into auth.users (id, email) values
      ('${GERENTE_A}', 'r9943-gerente@invariant.test'), ('${ADMIN_PLATAFORMA}', 'r9943-plataforma@invariant.test')
      on conflict do nothing;
    insert into public.organizations (id, slug, legal_name, display_name) values
      ('${A}', 'r9943-a', 'Empresa A', 'Empresa A'), ('${B}', 'r9943-b', 'Empresa B', 'Empresa B');
    insert into public.user_organizations (user_id, organization_id, role, accepted_at)
      values ('${GERENTE_A}', '${A}', 'manager', now());
    insert into public.channel_sessions (id, organization_id, waha_session_name, webhook_secret_encrypted) values
      ('${CANAL_A}', '${A}', 'r9943-a', '\\x00'::bytea), ('${CANAL_B}', '${B}', 'r9943-b', '\\x00'::bytea);
    insert into public.contacts (id, organization_id, display_name) values
      ('${CONTATO_A}', '${A}', 'Contato A'), ('${CONTATO_B}', '${B}', 'Contato B'), ('${CONTATO_B2}', '${B}', 'Contato B2');
    insert into public.crm_pipelines (id, organization_id, name, slug) values
      ('${FUNIL_A}', '${A}', 'Funil A', 'funil-a'), ('${FUNIL_B}', '${B}', 'Funil B', 'funil-b');
    insert into public.crm_stages (id, organization_id, pipeline_id, name, slug, position) values
      ('${ETAPA_A}', '${A}', '${FUNIL_A}', 'Novo', 'novo', 1000),
      ('${ETAPA_B}', '${B}', '${FUNIL_B}', 'Novo', 'novo', 1000);
    insert into public.financial_accounts (id, organization_id, name) values ('${CONTA_B}', '${B}', 'Caixa B');
  `);
});

describe("ponteiros entre tabelas da empresa", () => {
  it("toda chave de uma coluna entre tabelas com organization_id tem a conferência", () => {
    // O catálogo largo, sem os filtros da função: o que ela deixa de fora tem de ser nada.
    const foraDaFuncao = valor(`
      select coalesce(string_agg(r.relname || '.' || a.attname, ', ' order by 1), '')
        from pg_constraint c
        join pg_class r on r.oid = c.conrelid and r.relnamespace = 'public'::regnamespace and not r.relispartition
        join pg_class t on t.oid = c.confrelid and t.relnamespace = 'public'::regnamespace
        join pg_attribute a on a.attrelid = c.conrelid and a.attnum = c.conkey[1]
       where c.contype = 'f' and cardinality(c.conkey) = 1 and a.attname <> 'organization_id'
         and exists (select 1 from pg_attribute o where o.attrelid = c.conrelid and o.attname = 'organization_id' and not o.attisdropped)
         and exists (select 1 from pg_attribute o where o.attrelid = c.confrelid and o.attname = 'organization_id' and not o.attisdropped)
         and (r.relname, a.attname::text) not in (select p.tabela, p.coluna from public.fn_ponteiros_entre_empresas() p);`);
    expect(foraDaFuncao).toBe("");

    // A auditoria fica de fora de propósito: é registro e não se reescreve.
    const semConferencia = valor(`
      select coalesce(string_agg(p.tabela || '.' || p.coluna, ', ' order by 1), '')
        from public.fn_ponteiros_entre_empresas() p
       where p.tabela <> 'api_audit_log'
         and not exists (
           select 1 from pg_trigger tg
            where tg.tgrelid = p.rel and tg.tgname = 'zzz_ponteiros_da_mesma_empresa'
              and p.coluna = any (array_remove(string_to_array(encode(tg.tgargs, 'escape'), '\\000'), '')));`);
    expect(semConferencia).toBe("");
    expect(
      Number(valor(`select count(*) from public.fn_ponteiros_entre_empresas();`)),
    ).toBeGreaterThan(200);
  });

  it("a etapa não aponta para o funil de outra empresa, pela sessão nem pelo servidor", () => {
    const etapa = (id: string, funil: string) =>
      `insert into public.crm_stages (id, organization_id, pipeline_id, name, slug, position)
         values ('${id}', '${A}', '${funil}', 'Etapa', 'etapa-${id.slice(-2)}', 5000)`;
    expect(
      erro(() => servidor(`${etapa("f2000000-6666-4000-8000-0000000000c1", FUNIL_B)};`)),
    ).toContain("referencia_fora_da_empresa");
    expect(
      erro(() => como(GERENTE_A, `${etapa("f2000000-6666-4000-8000-0000000000c2", FUNIL_B)};`)),
    ).toContain("referencia_fora_da_empresa");
    expect(erro(() => servidor(`${etapa("f2000000-6666-4000-8000-0000000000c3", FUNIL_A)};`))).toBe(
      "",
    );
    expect(
      erro(() =>
        servidor(
          `update public.crm_stages set pipeline_id = '${FUNIL_B}' where id = 'f2000000-6666-4000-8000-0000000000c3';`,
        ),
      ),
    ).toContain("referencia_fora_da_empresa");
  });

  it("vale para o resto do catálogo: tarefa, demanda e nota com contato de outra empresa", () => {
    expect(
      erro(() =>
        servidor(
          `insert into public.crm_tasks (organization_id, title, contact_id) values ('${A}', 'x', '${CONTATO_B}');`,
        ),
      ),
    ).toContain("referencia_fora_da_empresa");
    expect(
      erro(() =>
        servidor(
          `insert into public.demandas (organization_id, contact_id) values ('${A}', '${CONTATO_B}');`,
        ),
      ),
    ).toContain("referencia_fora_da_empresa");
    expect(
      erro(() =>
        servidor(
          `insert into public.crm_tasks (organization_id, title, contact_id) values ('${A}', 'x', '${CONTATO_A}');`,
        ),
      ),
    ).toBe("");
  });

  it("a regra própria que já existia segue dando a mesma resposta", () => {
    expect(
      erro(() =>
        servidor(
          `insert into public.crm_leads (organization_id, pipeline_id, stage_id, title) values ('${A}', '${FUNIL_A}', '${ETAPA_B}', 'x');`,
        ),
      ),
    ).toContain("etapa_fora_do_funil");
  });

  it("linha antiga cruzada segue editável, e só o ponteiro novo é conferido", () => {
    legado(`insert into public.crm_tasks (id, organization_id, title, contact_id)
            values ('${TAREFA_ANTIGA}', '${A}', 'antiga', '${CONTATO_B}');`);
    expect(
      erro(() =>
        servidor(
          `update public.crm_tasks set title = 'novo título' where id = '${TAREFA_ANTIGA}';`,
        ),
      ),
    ).toBe("");
    expect(
      erro(() =>
        servidor(
          `update public.crm_tasks set contact_id = '${CONTATO_B2}' where id = '${TAREFA_ANTIGA}';`,
        ),
      ),
    ).toContain("referencia_fora_da_empresa");
    expect(
      erro(() =>
        servidor(
          `update public.crm_tasks set contact_id = '${CONTATO_A}' where id = '${TAREFA_ANTIGA}';`,
        ),
      ),
    ).toBe("");
  });

  it("tabela nova entra sozinha, e destino sem empresa (catálogo da plataforma) vale para todas", () => {
    sql(`
      create table public.zz_r9943_alvo (id uuid primary key, organization_id uuid);
      create table public.zz_r9943_ref (id uuid primary key, organization_id uuid not null,
        alvo_id uuid references public.zz_r9943_alvo(id));
      insert into public.zz_r9943_alvo values
        ('f2000000-9999-4000-8000-00000000000a', '${A}'),
        ('f2000000-9999-4000-8000-00000000000b', '${B}'),
        ('f2000000-9999-4000-8000-000000000000', null);
      select public.fn_amarrar_ponteiros_da_empresa();
    `);
    const ref = (id: string, alvo: string) =>
      `insert into public.zz_r9943_ref values ('${id}', '${A}', '${alvo}');`;
    expect(
      erro(() =>
        servidor(
          ref("f2000000-9999-4000-8000-0000000000a1", "f2000000-9999-4000-8000-00000000000b"),
        ),
      ),
    ).toContain("referencia_fora_da_empresa");
    expect(
      erro(() =>
        sql(ref("f2000000-9999-4000-8000-0000000000a2", "f2000000-9999-4000-8000-00000000000a")),
      ),
    ).toBe("");
    expect(
      erro(() =>
        sql(ref("f2000000-9999-4000-8000-0000000000a3", "f2000000-9999-4000-8000-000000000000")),
      ),
    ).toBe("");
    sql(
      `drop table public.zz_r9943_ref; drop table public.zz_r9943_alvo; select public.fn_amarrar_ponteiros_da_empresa();`,
    );
  });

  it("a tabela do módulo instalado nasce com a conferência", () => {
    sql(`select public.fn_financeiro_provisionar();`);
    expect(
      valor(
        `select count(*) from pg_trigger where tgrelid = 'public.sale_items'::regclass and tgname = 'zzz_ponteiros_da_mesma_empresa';`,
      ),
    ).toBe("1");
  });

  it("aplicar de novo anula o ponteiro antigo anulável, registra, e mantém o obrigatório", () => {
    // Um clone antes desta migration: sem o gatilho, com a linha cruzada gravada.
    sql(`
      drop trigger zzz_ponteiros_da_mesma_empresa on public.crm_tasks;
      drop trigger zzz_ponteiros_da_mesma_empresa on public.crm_stages;
    `);
    legado(`
      insert into public.crm_tasks (id, organization_id, title, contact_id)
        values ('${TAREFA_LIMPA}', '${A}', 'cruzada', '${CONTATO_B}');
      insert into public.crm_stages (id, organization_id, pipeline_id, name, slug, position)
        values ('${ETAPA_CRUZADA}', '${A}', '${FUNIL_B}', 'Cruzada', 'cruzada', 9000);
    `);
    sql(`select public.fn_amarrar_ponteiros_da_empresa();`);

    expect(
      valor(
        `select coalesce(contact_id::text, '<null>') from public.crm_tasks where id = '${TAREFA_LIMPA}';`,
      ),
    ).toBe("<null>");
    expect(valor(`select pipeline_id from public.crm_stages where id = '${ETAPA_CRUZADA}';`)).toBe(
      FUNIL_B,
    );
    expect(
      valor(`select metadata->>'linhas' from public.api_audit_log
              where organization_id = '${A}' and action = 'integrity.cross_org_reference_cleared'
                and metadata->>'tabela' = 'crm_tasks' and metadata->>'coluna' = 'contact_id';`),
    ).toBe("1");
    expect(
      valor(`select count(*) from pg_trigger where tgname = 'zzz_ponteiros_da_mesma_empresa'
              and tgrelid in ('public.crm_tasks'::regclass, 'public.crm_stages'::regclass);`),
    ).toBe("2");
    sql(`delete from public.crm_stages where id = '${ETAPA_CRUZADA}';`);
  });

  it("reaplicar sem mudança não recria o gatilho", () => {
    const antes = valor(
      `select string_agg(oid::text, ',' order by oid) from pg_trigger where tgname = 'zzz_ponteiros_da_mesma_empresa';`,
    );
    sql(`select public.fn_amarrar_ponteiros_da_empresa();`);
    expect(
      valor(
        `select string_agg(oid::text, ',' order by oid) from pg_trigger where tgname = 'zzz_ponteiros_da_mesma_empresa';`,
      ),
    ).toBe(antes);
  });
});

describe("exclusão da empresa presa por linha de outra", () => {
  const CONVERSA_CRUZADA = "f2000000-4444-4000-8000-0000000000a9";
  const FORMA_CRUZADA = "f2000000-8888-4000-8000-0000000000a9";

  beforeAll(() => {
    sql(
      `update public.organizations set status = 'suspended', suspended_at = now() where id = '${B}';`,
    );
  });

  it("coluna obrigatória de outra empresa: recusa legível, nada apagado", () => {
    legado(`insert into public.conversations (id, organization_id, contact_id, channel_session_id, status)
            values ('${CONVERSA_CRUZADA}', '${A}', '${CONTATO_B}', '${CANAL_A}', 'open');`);
    const e = erro(() => excluir(B, "r9943-b"));
    expect(e).toContain("organizacao_presa_por_outra_empresa");
    expect(e).toContain("conversations.contact_id (1)");
    expect(valor(`select count(*) from public.organizations where id = '${B}';`)).toBe("1");
    expect(
      valor(`select count(*) from public.conversations where id = '${CONVERSA_CRUZADA}';`),
    ).toBe("1");
    sql(`delete from public.conversations where id = '${CONVERSA_CRUZADA}';`);
  });

  it("qualquer outro 23503 da cascata vira a mesma recusa, com a tabela", () => {
    legado(`insert into public.payment_methods (id, organization_id, name, account_id)
            values ('${FORMA_CRUZADA}', '${A}', 'Pix', '${CONTA_B}');`);
    const e = erro(() => excluir(B, "r9943-b"));
    expect(e).toContain("organizacao_presa_por_referencia");
    expect(e).toContain("payment_methods");
    expect(valor(`select count(*) from public.organizations where id = '${B}';`)).toBe("1");
    sql(`delete from public.payment_methods where id = '${FORMA_CRUZADA}';`);
  });

  it("sem a linha alheia, a exclusão conclui", () => {
    expect(erro(() => excluir(B, "r9943-b"))).toBe("");
    expect(valor(`select count(*) from public.organizations where id = '${B}';`)).toBe("0");
  });
});

describe("reserva de conta do Instagram gravada antes da 9936", () => {
  const RESERVA = "f2000000-aaaa-4000-8000-00000000000a";
  const LEGITIMA = "f2000000-aaaa-4000-8000-0000000000a2";
  const DA_DONA = "f2000000-aaaa-4000-8000-0000000000b1";
  const C = "f2000000-0000-4000-8000-00000000000c";

  beforeAll(() => {
    sql(
      `insert into public.organizations (id, slug, legal_name, display_name) values ('${C}', 'r9943-c', 'Empresa C', 'Empresa C');`,
    );
    // Gravada direto, como a sessão fazia: id da conta alheia, sem token.
    legado(`
      insert into public.channel_sessions (id, organization_id, provider, instagram_account_id, webhook_secret_encrypted, status)
        values ('${RESERVA}', '${A}', 'instagram', '1784199430001', '\\x00'::bytea, 'WORKING');
      insert into public.channel_sessions (id, organization_id, provider, instagram_account_id, instagram_token_encrypted, webhook_secret_encrypted, status)
        values ('${LEGITIMA}', '${A}', 'instagram', '1784199430002', '\\x01'::bytea, '\\x00'::bytea, 'WORKING');
    `);
  });

  it("antes da limpeza a dona real não conecta a conta", () => {
    expect(
      erro(() =>
        servidor(`insert into public.channel_sessions (organization_id, provider, instagram_account_id, instagram_token_encrypted, webhook_secret_encrypted)
                  values ('${C}', 'instagram', '1784199430001', '\\x02'::bytea, '\\x00'::bytea);`),
      ),
    ).toContain("channel_sessions_instagram_conta_ativa");
  });

  it("aplicar o bloco arquiva a reserva, registra e libera o id; a linha com token fica", () => {
    sql(blocoDoBaseline());
    expect(
      valor(
        `select (archived_at is not null)::text || ':' || status_reason from public.channel_sessions where id = '${RESERVA}';`,
      ),
    ).toBe("true:instagram_reserva_sem_posse");
    expect(
      valor(
        `select (archived_at is null)::text from public.channel_sessions where id = '${LEGITIMA}';`,
      ),
    ).toBe("true");
    expect(
      valor(`select count(*) from public.api_audit_log
              where action = 'instagram_channel.reservation_released' and resource_id = '${RESERVA}' and organization_id = '${A}';`),
    ).toBe("1");
    expect(
      erro(() =>
        servidor(`insert into public.channel_sessions (id, organization_id, provider, instagram_account_id, instagram_token_encrypted, webhook_secret_encrypted)
                  values ('${DA_DONA}', '${C}', 'instagram', '1784199430001', '\\x02'::bytea, '\\x00'::bytea);`),
      ),
    ).toBe("");
  });

  it("aplicar de novo não mexe em mais nada", () => {
    sql(blocoDoBaseline());
    expect(
      valor(
        `select count(*) from public.api_audit_log where action = 'instagram_channel.reservation_released';`,
      ),
    ).toBe("1");
    expect(
      valor(
        `select (archived_at is null)::text from public.channel_sessions where id = '${DA_DONA}';`,
      ),
    ).toBe("true");
  });
});
