/**
 * TRABALHO DO SERVIDOR SÓ PELO SERVIDOR (migration 9959).
 *
 * 1. `emit_event` com sessão só emite os tipos da lista de permissão, cada um
 *    com o papel mínimo de quem o emite pela tela. Quem só lê não emite evento
 *    de negócio, tipo inventado não nasce, e o gatilho de tabela segue emitindo
 *    o fato da linha como antes. O servidor, sem sessão, não passa pela lista.
 * 2. `cron_jobs` é escrita só do servidor: a sessão lê a fila da própria
 *    organização e não grava, não altera nem apaga.
 *
 * Organização, pessoas e linhas próprias (prefixo fa410000): nada do seed comum
 * é mexido.
 */
import { beforeAll, describe, expect, it } from "vitest";

import { sql } from "./gov-helpers";
import { motivoDoErro } from "./psql-transporte";

const ORG = "fa410000-0000-4000-8000-000000000001";
const VIZINHA = "fa410000-0000-4000-8000-000000000002";
const VIEWER = "fa410000-1111-4000-8000-000000000001";
const AGENTE = "fa410000-1111-4000-8000-000000000002";
const GERENTE = "fa410000-1111-4000-8000-000000000003";
const ADMIN = "fa410000-1111-4000-8000-000000000004";
const CONTATO = "fa410000-3333-4000-8000-000000000001";
const CONTATO_VIZINHO = "fa410000-3333-4000-8000-000000000002";
const FUNIL = "fa410000-5555-4000-8000-000000000001";
const ETAPA = "fa410000-5555-4000-8000-000000000002";
const NEGOCIO = "fa410000-6666-4000-8000-000000000001";
const AGENDADO = "fa410000-7777-4000-8000-000000000001";
const AGENDADO_VIZINHO = "fa410000-7777-4000-8000-000000000002";

const PESSOAS: Array<[string, string]> = [
  [VIEWER, "viewer"],
  [AGENTE, "agent"],
  [GERENTE, "manager"],
  [ADMIN, "admin"],
];

function comoSessao(usuario: string, corpo: string): string {
  return `
    begin;
    set local role authenticated;
    select set_config('request.jwt.claims', '{"sub":"${usuario}"}', true) is not null;
    ${corpo}
    rollback;`;
}

function emite(tipo: string, kind = "contact", id = CONTATO): string {
  return `select 'EMITIU:' || public.emit_event('${tipo}', '${kind}', '${id}'::uuid,
    '{}'::jsonb, '{}'::jsonb, '${ORG}'::uuid);`;
}

function erroDe(script: string): string | null {
  try {
    sql(script);
    return null;
  } catch (err) {
    return motivoDoErro(err);
  }
}

beforeAll(() => {
  const pessoas = PESSOAS.map(
    ([id, papel]) => `
      insert into auth.users (id, email) values ('${id}', '${papel}.lote4@invariant.test') on conflict do nothing;
      insert into public.user_organizations (user_id, organization_id, role, accepted_at)
        values ('${id}', '${ORG}', '${papel}', now()) on conflict do nothing;`,
  ).join("\n");
  sql(`
    insert into public.organizations (id, slug, legal_name, display_name) values
      ('${ORG}', 'lote4-trabalho', 'Lote 4 Trabalho', 'Lote 4 Trabalho'),
      ('${VIZINHA}', 'lote4-trabalho-vizinha', 'Lote 4 Vizinha', 'Lote 4 Vizinha')
      on conflict do nothing;
    ${pessoas}
    insert into public.contacts (id, organization_id, display_name) values
      ('${CONTATO}', '${ORG}', 'Contato do lote 4'),
      ('${CONTATO_VIZINHO}', '${VIZINHA}', 'Contato da vizinha')
      on conflict do nothing;
    insert into public.crm_pipelines (id, organization_id, name, slug)
      values ('${FUNIL}', '${ORG}', 'Lote 4', 'lote4') on conflict do nothing;
    insert into public.crm_stages (id, organization_id, pipeline_id, name, slug, position)
      values ('${ETAPA}', '${ORG}', '${FUNIL}', 'Novo', 'novo', 1000) on conflict do nothing;
    insert into public.crm_leads (id, organization_id, pipeline_id, stage_id, contact_id, title)
      values ('${NEGOCIO}', '${ORG}', '${FUNIL}', '${ETAPA}', '${CONTATO}', 'Negócio do lote 4')
      on conflict do nothing;
    insert into public.cron_jobs (id, organization_id, contact_id, kind, job_kind, next_run_at, enabled) values
      ('${AGENDADO}', '${ORG}', '${CONTATO}', 'at', 'followup_turn', now() + interval '1 day', true),
      ('${AGENDADO_VIZINHO}', '${VIZINHA}', '${CONTATO_VIZINHO}', 'at', 'followup_turn', now() + interval '1 day', true)
      on conflict do nothing;
  `);
});

describe("emit_event pela sessão: lista de permissão por tipo e papel", () => {
  it("quem só lê NÃO emite mudança de etapa — 42501 session_event_not_allowed", () => {
    const erro = erroDe(comoSessao(VIEWER, emite("lead.stage_changed", "crm_lead", NEGOCIO)));
    expect(erro, "um viewer emitiu lead.stage_changed SEM erro").not.toBeNull();
    expect(erro).toContain("session_event_not_allowed");
  });

  it("controle: o atendente emite mudança de etapa, como a rota de mover", () => {
    expect(sql(comoSessao(AGENTE, emite("lead.stage_changed", "crm_lead", NEGOCIO)))).toContain("EMITIU:");
  });

  it("controle: quem só lê emite o tipo da própria tela de perfil", () => {
    expect(sql(comoSessao(VIEWER, emite("user.profile_updated", "user", VIEWER)))).toContain("EMITIU:");
  });

  it("tipo que nenhuma tela emite NÃO nasce pela sessão, nem para o admin", () => {
    const erro = erroDe(comoSessao(ADMIN, emite("algo.inventado")));
    expect(erro, "a sessão emitiu um tipo fora da lista").not.toBeNull();
    expect(erro).toContain("session_event_not_allowed");
  });

  it("anonimizar é do admin: o atendente não emite contact.anonymized", () => {
    expect(erroDe(comoSessao(AGENTE, emite("contact.anonymized")))).toContain("session_event_not_allowed");
    expect(sql(comoSessao(ADMIN, emite("contact.anonymized")))).toContain("EMITIU:");
  });

  it("atribuir em lote é do gerente, como a rota", () => {
    const lote = (u: string) =>
      comoSessao(u, `select 'EMITIU:' || public.emit_event('lead.bulk_assigned', 'crm_lead', null,
        '{}'::jsonb, '{}'::jsonb, '${ORG}'::uuid);`);
    expect(erroDe(lote(AGENTE))).toContain("session_event_not_allowed");
    expect(sql(lote(GERENTE))).toContain("EMITIU:");
  });

  it("nem pelo fn_log_event, que delega a emit_event", () => {
    const erro = erroDe(
      comoSessao(
        VIEWER,
        `select 'EMITIU:' || public.fn_log_event('${ORG}'::uuid, 'contact.updated',
          jsonb_build_object('contact_id', '${CONTATO}'));`,
      ),
    );
    expect(erro, "fn_log_event emitiu pela sessão de quem só lê").not.toBeNull();
    expect(erro).toContain("session_event_not_allowed");
  });

  it("o gatilho de tabela segue emitindo o fato da linha pela sessão (ganhar o negócio)", () => {
    const saida = sql(
      comoSessao(
        GERENTE,
        `update public.crm_leads set status = 'won', closed_at = now() where id = '${NEGOCIO}';
         reset role;
         select 'GANHOS:' || count(*) from public.event_log
          where organization_id = '${ORG}' and event_type = 'lead.won' and entity_id = '${NEGOCIO}';`,
      ),
    );
    expect(saida).toContain("GANHOS:1");
  });

  it("o servidor (sem sessão) emite qualquer tipo, como antes", () => {
    const saida = sql(`
      begin;
      set local role service_role;
      ${emite("algo.inventado")}
      rollback;`);
    expect(saida).toContain("EMITIU:");
  });
});

describe("cron_jobs: a sessão lê a fila e só o servidor grava", () => {
  it("o atendente NÃO agenda turno pela REST", () => {
    const erro = erroDe(
      comoSessao(
        GERENTE,
        `insert into public.cron_jobs (organization_id, contact_id, kind, job_kind, next_run_at, payload)
           values ('${ORG}', '${CONTATO}', 'at', 'inbound_turn', now(), '{}'::jsonb);`,
      ),
    );
    expect(erro, "a sessão gravou em cron_jobs").not.toBeNull();
    expect(erro).toContain("permission denied");
  });

  it("nem altera nem apaga o que o servidor agendou", () => {
    const altera = erroDe(
      comoSessao(ADMIN, `update public.cron_jobs set payload = '{"x":1}'::jsonb where id = '${AGENDADO}';`),
    );
    expect(altera).toContain("permission denied");
    const apaga = erroDe(comoSessao(ADMIN, `delete from public.cron_jobs where id = '${AGENDADO}';`));
    expect(apaga).toContain("permission denied");
    expect(sql(`select count(*) from public.cron_jobs where id = '${AGENDADO}' and payload = '{}'::jsonb;`)).toBe("1");
  });

  it("controle: todo membro LÊ a fila da própria organização, e zero da vizinha", () => {
    const conta = (u: string, id: string) =>
      sql(comoSessao(u, `select 'N:' || count(*) from public.cron_jobs where id = '${id}';`));
    expect(conta(VIEWER, AGENDADO)).toContain("N:1");
    expect(conta(AGENTE, AGENDADO)).toContain("N:1");
    expect(conta(ADMIN, AGENDADO_VIZINHO)).toContain("N:0");
  });

  it("controle: o servidor agenda", () => {
    const saida = sql(`
      begin;
      set local role service_role;
      insert into public.cron_jobs (organization_id, contact_id, kind, job_kind, next_run_at)
        values ('${ORG}', '${CONTATO}', 'at', 'followup_turn', now() + interval '2 days');
      select 'GRAVOU';
      rollback;`);
    expect(saida).toContain("GRAVOU");
  });

  it("a tabela sem escrita da sessão fica no contrato só do servidor (sem trava de suporte)", () => {
    expect(
      sql(`select count(*) from pg_policies where schemaname = 'public' and tablename = 'cron_jobs'
             and policyname like 'support_write_%';`),
    ).toBe("0");
    expect(
      // A restritiva `mfa_provada` (for all) continua: ela estreita também a leitura.
      sql(`select count(*) from pg_policies where schemaname = 'public' and tablename = 'cron_jobs'
             and cmd = 'ALL' and permissive = 'PERMISSIVE';`),
    ).toBe("0");
  });
});
