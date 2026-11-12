/**
 * A VEZ DE CADA EMPRESA NAS FILAS DO SERVIDOR (migration 9969).
 *
 * 1. Os lotes das mensagens agendadas, das esperas de automação e do dreno de
 *    eventos saem do banco na ordem "a primeira de cada empresa, depois a
 *    segunda...": uma empresa com fila grande não impede a outra de andar, e
 *    dentro da mesma empresa a ordem continua a de antes (hora, depois id).
 * 2. A fila de turnos do agente (`claimJobs`) não deixa uma empresa passar do
 *    teto de jobs rodando quando outra empresa disputa a vaga; com uma empresa
 *    só, o teto não se aplica.
 * 3. `emit_event` pela sessão tem teto por minuto; o servidor e as outras
 *    empresas não sentem o teto de quem o atingiu.
 * 4. As três funções do lote são só do servidor.
 *
 * Organizações, pessoas e linhas próprias (prefixo fa530000).
 */
import pg from "pg";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";

import { claimJobs } from "@/lib/agent-engine/queue/queue";

import { lastLine, sql } from "./gov-helpers";
import { motivoDoErro } from "./psql-transporte";

if (!process.env.TEST_DB_CONTAINER) throw new Error("Rode por pnpm test:db");

const GRANDE = "fa530000-0000-4000-8000-000000000001";
const PEQUENA = "fa530000-0000-4000-8000-000000000002";
const ORGS = [GRANDE, PEQUENA];
const ADMIN_GRANDE = "fa530000-1111-4000-8000-000000000001";
const ADMIN_PEQUENA = "fa530000-1111-4000-8000-000000000002";
const CONTATO_GRANDE = "fa530000-3333-4000-8000-000000000001";
const CONTATO_PEQUENA = "fa530000-3333-4000-8000-000000000002";
const CANAL_GRANDE = "fa530000-4444-4000-8000-000000000001";
const CANAL_PEQUENA = "fa530000-4444-4000-8000-000000000002";
const CONVERSA_GRANDE = "fa530000-5555-4000-8000-000000000001";
const CONVERSA_PEQUENA = "fa530000-5555-4000-8000-000000000002";
const REGRA_GRANDE = "fa530000-6666-4000-8000-000000000001";
const REGRA_PEQUENA = "fa530000-6666-4000-8000-000000000002";
const TIPO = "lote5_recursos.teste";

const pool = new pg.Pool({
  connectionString: `postgresql://postgres:postgres@127.0.0.1:${process.env.TEST_DB_PORT ?? 54329}/postgres`,
  max: 2,
});

/** `id` com um número no fim: a ordem do texto é a ordem do número. */
const id = (bloco: string, i: number) => `fa530000-${bloco}-4000-8000-${String(i).padStart(12, "0")}`;

function ids(script: string): string[] {
  const out = lastLine(sql(script));
  return JSON.parse(out) as string[];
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
  sql(`
    insert into public.organizations (id, slug, legal_name, display_name) values
      ('${GRANDE}', 'lote5-recursos-grande', 'Lote 5 Grande', 'Lote 5 Grande'),
      ('${PEQUENA}', 'lote5-recursos-pequena', 'Lote 5 Pequena', 'Lote 5 Pequena')
      on conflict do nothing;
    insert into auth.users (id, email) values
      ('${ADMIN_GRANDE}', 'admin.grande.lote5@invariant.test'),
      ('${ADMIN_PEQUENA}', 'admin.pequena.lote5@invariant.test')
      on conflict do nothing;
    insert into public.user_organizations (user_id, organization_id, role, accepted_at) values
      ('${ADMIN_GRANDE}', '${GRANDE}', 'admin', now()),
      ('${ADMIN_PEQUENA}', '${PEQUENA}', 'admin', now())
      on conflict do nothing;
    insert into public.contacts (id, organization_id, display_name) values
      ('${CONTATO_GRANDE}', '${GRANDE}', 'Contato da grande'),
      ('${CONTATO_PEQUENA}', '${PEQUENA}', 'Contato da pequena')
      on conflict do nothing;
    insert into public.channel_sessions (id, organization_id, waha_session_name, webhook_secret_encrypted, status) values
      ('${CANAL_GRANDE}', '${GRANDE}', 'lote5-recursos-grande', '\\x00'::bytea, 'WORKING'),
      ('${CANAL_PEQUENA}', '${PEQUENA}', 'lote5-recursos-pequena', '\\x00'::bytea, 'WORKING')
      on conflict do nothing;
    insert into public.conversations (id, organization_id, contact_id, channel_session_id, status) values
      ('${CONVERSA_GRANDE}', '${GRANDE}', '${CONTATO_GRANDE}', '${CANAL_GRANDE}', 'open'),
      ('${CONVERSA_PEQUENA}', '${PEQUENA}', '${CONTATO_PEQUENA}', '${CANAL_PEQUENA}', 'open')
      on conflict do nothing;
    insert into public.automation_rules (id, organization_id, name, trigger_event) values
      ('${REGRA_GRANDE}', '${GRANDE}', 'Regra da grande', 'contact.created'),
      ('${REGRA_PEQUENA}', '${PEQUENA}', 'Regra da pequena', 'contact.created')
      on conflict do nothing;
  `);
});

afterAll(async () => {
  sql(`
    delete from public.event_log where organization_id in ('${GRANDE}', '${PEQUENA}');
    delete from public.job_queue where organization_id in ('${GRANDE}', '${PEQUENA}');
  `);
  await pool.end();
});

/* ───────────── 1. o lote das três filas ───────────── */

describe("dreno de eventos: a primeira de cada empresa, depois a segunda", () => {
  beforeAll(() => {
    // A grande tem 60 pendentes MAIS ANTIGOS que os 2 da pequena; pela data
    // só, o lote de 10 seria todo da grande.
    const grandes = Array.from(
      { length: 60 },
      (_, i) =>
        `('${id("7777", i)}', '${GRANDE}', '${TIPO}', 'test', now() - interval '2 hours' + make_interval(secs => ${i}))`,
    ).join(",\n");
    sql(`
      delete from public.event_log where organization_id in ('${GRANDE}', '${PEQUENA}');
      insert into public.event_log (id, organization_id, event_type, entity_kind, created_at) values
        ${grandes},
        ('${id("7778", 1)}', '${PEQUENA}', '${TIPO}', 'test', now() - interval '1 hour'),
        ('${id("7778", 2)}', '${PEQUENA}', '${TIPO}', 'test', now() - interval '59 minutes'),
        -- fora do lote: outro tipo, em espera, e já processado
        ('${id("7779", 1)}', '${PEQUENA}', 'lote5_recursos.outro', 'test', now() - interval '3 hours'),
        ('${id("7779", 2)}', '${PEQUENA}', '${TIPO}', 'test', now() - interval '3 hours');
      update public.event_log set next_attempt_at = now() + interval '1 hour' where id = '${id("7779", 2)}';
    `);
  });

  const lote = (limite: number) =>
    ids(`select coalesce(json_agg(l.id), '[]') from public.fn_lote_justo_de_eventos(
      array['${TIPO}'], now(), ${limite}) l
      where l.id in (select e.id from public.event_log e where e.organization_id in ('${GRANDE}', '${PEQUENA}'));`);

  it("a empresa com fila pequena entra no lote mesmo atrás de uma fila grande e mais antiga", () => {
    const l = lote(10);
    expect(l).toContain(id("7778", 1));
    expect(l).toContain(id("7778", 2));
  });

  it("dentro da mesma empresa a ordem continua do mais antigo ao mais novo", () => {
    const daGrande = lote(10).filter((x) => x.startsWith("fa530000-7777"));
    expect(daGrande).toEqual(Array.from({ length: daGrande.length }, (_, i) => id("7777", i)));
    expect(daGrande.length).toBeGreaterThan(0);
  });

  it("tipo que não foi pedido e evento em espera não entram", () => {
    const l = lote(100);
    expect(l).not.toContain(id("7779", 1));
    expect(l).not.toContain(id("7779", 2));
  });
});

describe("mensagens agendadas: a primeira de cada empresa, depois a segunda", () => {
  beforeAll(() => {
    const grandes = Array.from(
      { length: 30 },
      (_, i) =>
        `('${id("8888", i)}', '${GRANDE}', '${CONVERSA_GRANDE}', '${CONTATO_GRANDE}', 'oi', now() - interval '2 hours' + make_interval(secs => ${i}), '${ADMIN_GRANDE}')`,
    ).join(",\n");
    sql(`
      delete from public.scheduled_messages where organization_id in ('${GRANDE}', '${PEQUENA}');
      insert into public.scheduled_messages (id, organization_id, conversation_id, contact_id, body, send_at, created_by) values
        ${grandes},
        ('${id("8889", 1)}', '${PEQUENA}', '${CONVERSA_PEQUENA}', '${CONTATO_PEQUENA}', 'oi', now() - interval '1 minute', '${ADMIN_PEQUENA}'),
        ('${id("8889", 2)}', '${PEQUENA}', '${CONVERSA_PEQUENA}', '${CONTATO_PEQUENA}', 'oi', now() + interval '1 hour', '${ADMIN_PEQUENA}');
    `);
  });

  const lote = (limite: number) =>
    ids(`select coalesce(json_agg(l.id), '[]') from public.fn_lote_justo_de_agendadas(
      now(), now() - interval '5 minutes', ${limite}) l
      where l.id in (select s.id from public.scheduled_messages s where s.organization_id in ('${GRANDE}', '${PEQUENA}'));`);

  it("a vencida da empresa pequena sai na mesma rodada que as da grande", () => {
    expect(lote(20)).toContain(id("8889", 1));
  });

  it("dentro da mesma empresa a ordem continua pela hora marcada, e a futura não sai", () => {
    const l = lote(20);
    const daGrande = l.filter((x) => x.startsWith("fa530000-8888"));
    expect(daGrande).toEqual(Array.from({ length: daGrande.length }, (_, i) => id("8888", i)));
    expect(l).not.toContain(id("8889", 2));
  });
});

describe("esperas de automação: a primeira de cada empresa, depois a segunda", () => {
  beforeAll(() => {
    const grandes = Array.from(
      { length: 40 },
      (_, i) =>
        `('${id("9999", i)}', '${GRANDE}', '${REGRA_GRANDE}', '{}'::jsonb, '[]'::jsonb, '0', now() - interval '2 hours' + make_interval(secs => ${i}))`,
    ).join(",\n");
    sql(`
      delete from public.automation_rule_waits where organization_id in ('${GRANDE}', '${PEQUENA}');
      insert into public.automation_rule_waits (id, organization_id, rule_id, evento, acoes, caminho, retomar_em) values
        ${grandes},
        ('${id("999a", 1)}', '${PEQUENA}', '${REGRA_PEQUENA}', '{}'::jsonb, '[]'::jsonb, '0', now() - interval '1 minute');
    `);
  });

  it("a espera vencida da empresa pequena é retomada na mesma rodada", () => {
    const l = ids(`select coalesce(json_agg(l.id), '[]') from public.fn_lote_justo_de_esperas(
      now(), now() - interval '10 minutes', 30) l
      where l.id in (select w.id from public.automation_rule_waits w where w.organization_id in ('${GRANDE}', '${PEQUENA}'));`);
    expect(l).toContain(id("999a", 1));
    const daGrande = l.filter((x) => x.startsWith("fa530000-9999"));
    expect(daGrande).toEqual(Array.from({ length: daGrande.length }, (_, i) => id("9999", i)));
  });
});

/* ───────────── 2. a fila de turnos do agente ───────────── */

describe("claimJobs: teto por empresa quando há disputa", () => {
  // Job pendente de outro arquivo da suíte (que já terminou) não pode disputar a
  // vaga destes casos: fica adiado durante o bloco e volta como estava.
  let estacionados: string[] = [];
  beforeAll(async () => {
    const { rows } = await pool.query<{ id: string }>(
      `update job_queue set run_after = run_after + interval '100 years'
        where status = 'pending' and run_after <= now() and not (organization_id = any($1::uuid[]))
        returning id`,
      [ORGS],
    );
    estacionados = rows.map((r) => r.id);
  });
  afterAll(async () => {
    await pool.query(`update job_queue set run_after = run_after - interval '100 years' where id = any($1::uuid[])`, [
      estacionados,
    ]);
  });
  afterEach(async () => {
    await pool.query(`delete from job_queue where organization_id = any($1::uuid[])`, [ORGS]);
  });

  async function rodando(): Promise<number> {
    const { rows } = await pool.query<{ n: number }>(`select count(*)::int as n from job_queue where status = 'running'`);
    return rows[0]!.n;
  }

  async function enfileirar(org: string, bloco: string, n: number, minutosAtras: number, status = "pending") {
    for (let i = 0; i < n; i++) {
      await pool.query(
        `insert into job_queue (id, organization_id, kind, priority, run_after, status, locked_by, locked_at)
         values ($1, $2, 'flywheel', 0, now() - make_interval(mins => $3) + make_interval(secs => $4), $5,
                 case when $5 = 'running' then 'outro-worker' end, case when $5 = 'running' then now() end)`,
        [id(bloco, i), org, minutosAtras, i, status],
      );
    }
  }

  it("a empresa pequena ganha vaga mesmo com a grande na frente da fila", async () => {
    await enfileirar(GRANDE, "aaaa", 6, 30);
    await enfileirar(PEQUENA, "bbbb", 1, 1);
    const livres = 3;
    const pegos = await claimJobs(pool, {
      workerId: "lote5",
      maxConcurrency: (await rodando()) + livres,
      maxConcurrencyPorEmpresa: 2,
    });
    expect(pegos.map((j) => j.id).sort()).toEqual([id("aaaa", 0), id("aaaa", 1), id("bbbb", 0)].sort());
  });

  it("os jobs que a empresa já tem rodando contam no teto dela", async () => {
    await enfileirar(GRANDE, "cccc", 2, 60, "running");
    await enfileirar(GRANDE, "aaaa", 3, 30);
    await enfileirar(PEQUENA, "bbbb", 1, 1);
    const pegos = await claimJobs(pool, {
      workerId: "lote5",
      maxConcurrency: (await rodando()) + 3,
      maxConcurrencyPorEmpresa: 2,
    });
    expect(pegos.map((j) => j.id)).toEqual([id("bbbb", 0)]);
  });

  it("controle: com uma empresa só na disputa, ela usa todas as vagas, na ordem de antes", async () => {
    await enfileirar(GRANDE, "aaaa", 6, 30);
    const pegos = await claimJobs(pool, {
      workerId: "lote5",
      maxConcurrency: (await rodando()) + 4,
      maxConcurrencyPorEmpresa: 2,
    });
    expect(pegos.map((j) => j.id).sort()).toEqual([0, 1, 2, 3].map((i) => id("aaaa", i)));
  });
});

/* ───────────── 3. teto de emissão da sessão ───────────── */

describe("emit_event pela sessão: teto por minuto", () => {
  // Tipo que vai para a fila (`pending`): os de registro nascem `done` e nem
  // entram na conta (`fn_event_log_marca_registro`).
  const encherDaSessao = (org: string, marca: boolean) => `
    insert into public.event_log (organization_id, event_type, entity_kind, metadata)
    select '${org}', 'lead.stage_changed', 'crm_lead',
           ${marca ? `'{"emitido_pela_sessao": true}'::jsonb` : `'{}'::jsonb`}
      from generate_series(1, 1000);`;
  const emite = (_usuario: string) =>
    `select 'EMITIU:' || public.emit_event('lead.stage_changed', 'crm_lead', gen_random_uuid(),
      '{}'::jsonb, '{}'::jsonb, null);`;

  it("acima de 1.000 eventos da sessão no último minuto, a sessão recusa com session_event_rate", () => {
    const erro = erroDe(`
      begin;
      ${encherDaSessao(GRANDE, true)}
      set local role authenticated;
      select set_config('request.jwt.claims', '{"sub":"${ADMIN_GRANDE}"}', true) is not null;
      ${emite(ADMIN_GRANDE)}
      rollback;`);
    expect(erro, "a sessão emitiu com a fila da empresa no teto").not.toBeNull();
    expect(erro).toContain("session_event_rate");
  });

  it("o teto é da empresa: a outra empresa, no mesmo instante, emite", () => {
    const out = sql(`
      begin;
      ${encherDaSessao(GRANDE, true)}
      set local role authenticated;
      select set_config('request.jwt.claims', '{"sub":"${ADMIN_PEQUENA}"}', true) is not null;
      ${emite(ADMIN_PEQUENA)}
      rollback;`);
    expect(out).toContain("EMITIU:");
  });

  it("o que o servidor emitiu não conta no teto da sessão", () => {
    const out = sql(`
      begin;
      ${encherDaSessao(GRANDE, false)}
      set local role authenticated;
      select set_config('request.jwt.claims', '{"sub":"${ADMIN_GRANDE}"}', true) is not null;
      ${emite(ADMIN_GRANDE)}
      rollback;`);
    expect(out).toContain("EMITIU:");
  });

  it("o servidor, sem sessão, não passa pelo teto", () => {
    const out = sql(`
      begin;
      ${encherDaSessao(GRANDE, true)}
      select 'EMITIU:' || public.emit_event('contact.created', 'contact', '${CONTATO_GRANDE}'::uuid,
        '{}'::jsonb, '{}'::jsonb, '${GRANDE}'::uuid);
      rollback;`);
    expect(out).toContain("EMITIU:");
  });

  it("o evento emitido pela sessão leva a marca que a contagem lê, e o do servidor não", () => {
    const marcaDe = (emissao: string, sessao: boolean) =>
      sql(`
        begin;
        ${sessao ? `set local role authenticated;
        select set_config('request.jwt.claims', '{"sub":"${ADMIN_GRANDE}"}', true) is not null;` : ""}
        ${emissao} \\gset
        reset role;
        select 'MARCA:' || coalesce(metadata->>'emitido_pela_sessao', 'nenhuma')
          from public.event_log where id = :'eid';
        rollback;`);
    expect(
      marcaDe(
        `select public.emit_event('user.profile_updated', 'user', '${ADMIN_GRANDE}'::uuid,
           '{}'::jsonb, '{}'::jsonb, null) as eid`,
        true,
      ),
    ).toContain("MARCA:true");
    expect(
      marcaDe(
        `select public.emit_event('contact.created', 'contact', '${CONTATO_GRANDE}'::uuid,
           '{}'::jsonb, '{}'::jsonb, '${GRANDE}'::uuid) as eid`,
        false,
      ),
    ).toContain("MARCA:nenhuma");
  });
});

/* ───────────── 4. só o servidor chama o lote ───────────── */

describe("as funções do lote são só do servidor", () => {
  it.each([
    "public.fn_lote_justo_de_eventos(text[], timestamptz, integer)",
    "public.fn_lote_justo_de_agendadas(timestamptz, timestamptz, integer)",
    "public.fn_lote_justo_de_esperas(timestamptz, timestamptz, integer)",
  ])("%s: anon e authenticated sem EXECUTE, service_role com", (fn) => {
    const out = lastLine(
      sql(`select has_function_privilege('anon', '${fn}', 'EXECUTE')
              || ',' || has_function_privilege('authenticated', '${fn}', 'EXECUTE')
              || ',' || has_function_privilege('service_role', '${fn}', 'EXECUTE');`),
    );
    expect(out).toBe("false,false,true");
  });
});
