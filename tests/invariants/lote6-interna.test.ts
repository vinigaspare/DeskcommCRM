/**
 * Lote 6, frente interna (migration 9973), contra Postgres real com o
 * `baseline.sql` aplicado.
 *
 * 1. `fn_email_gravar_leitura`: a rodada do e-mail grava em `metadata.email` só
 *    o ponteiro da leitura. O que outra escrita pôs no canal durante a leitura
 *    (portão da IA, pausa) fica; servidor, usuário e nome da caixa não mudam
 *    pelo ponteiro; caixa arquivada, reconectada (senha cifrada nova) ou de
 *    outro servidor não é tocada; só `service_role` executa.
 * 2. `automation_rule_event_claims`: a chave (regra, evento) é única, a segunda
 *    reserva do mesmo par não entra, outro evento entra, a poda do evento leva
 *    a reserva, e a tabela é só do servidor.
 *
 * Só dado fictício.
 */
import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { countAs, GOV_AGENT_A, GOV_ORG, seedGov } from "./gov-helpers";

const PORTA = process.env.TEST_DB_PORT ?? "54329";
const pool = new pg.Pool({
  connectionString: `postgres://postgres:postgres@127.0.0.1:${PORTA}/postgres`,
  max: 4,
});

const id = (grupo: string, n: number) =>
  `fb640000-${grupo}-4000-8000-${String(n).padStart(12, "0")}`;

const ORG = id("0000", 1);
const OUTRA_ORG = id("0000", 2);
const CAIXA = id("1111", 1);
const REGRA = id("2222", 1);
const EVENTO = id("3333", 1);
const OUTRO_EVENTO = id("3333", 2);
const SENHA = "\\x0102030405";

const CONFIG = {
  nome: "Empresa Fictícia",
  usuario: "contato@empresa-ficticia.test",
  imapHost: "imap.provedor-ficticio.test",
  imapPort: 993,
  smtpHost: "smtp.provedor-ficticio.test",
  smtpPort: 465,
  ultimaUid: 10,
  uidValidity: "1",
};

async function q<T extends pg.QueryResultRow = Record<string, unknown>>(
  texto: string,
  params: unknown[] = [],
) {
  return (await pool.query<T>(texto, params)).rows;
}

/** A caixa como a reconexão a deixa: metadata inicial, WORKING, sem arquivo. */
async function caixaNova(metadataExtra: Record<string, unknown> = {}): Promise<void> {
  await q(
    `update public.channel_sessions
        set metadata = $2::jsonb, status = 'WORKING', status_reason = null, archived_at = null,
            email_password_encrypted = $3::bytea
      where id = $1`,
    [
      CAIXA,
      JSON.stringify({ ai_gate: "open", disabled: false, ...metadataExtra, email: CONFIG }),
      SENHA,
    ],
  );
}

async function gravar(
  ponteiro: Record<string, unknown>,
  lida: { org?: string; senha?: string; host?: string; usuario?: string } = {},
): Promise<boolean> {
  const [r] = await q<{ gravou: boolean }>(
    `select public.fn_email_gravar_leitura($1, $2, $3, $4, $5, $6::jsonb) as gravou`,
    [
      lida.org ?? ORG,
      CAIXA,
      lida.senha ?? SENHA,
      lida.host ?? CONFIG.imapHost,
      lida.usuario ?? CONFIG.usuario,
      JSON.stringify(ponteiro),
    ],
  );
  return r!.gravou;
}

async function canal() {
  const [r] = await q<{
    metadata: Record<string, unknown>;
    status: string;
    status_reason: string | null;
  }>(`select metadata, status, status_reason from public.channel_sessions where id = $1`, [CAIXA]);
  return r!;
}

beforeAll(async () => {
  seedGov();
  await q(
    `insert into public.organizations (id, slug, legal_name, display_name)
       values ($1, 'fb64-org', 'Org Fictícia', 'Org Fictícia'), ($2, 'fb64-outra', 'Outra', 'Outra')
     on conflict (id) do nothing`,
    [ORG, OUTRA_ORG],
  );
  await q(
    `insert into public.channel_sessions
       (id, organization_id, provider, email_address, email_password_encrypted, display_name, status, webhook_secret_encrypted, metadata)
     values ($1, $2, 'email', $3, $4::bytea, $3, 'WORKING', '\\x00'::bytea, '{}'::jsonb)
     on conflict (id) do nothing`,
    [CAIXA, ORG, CONFIG.usuario, SENHA],
  );
  await q(
    `insert into public.automation_rules (id, organization_id, name, trigger_event, conditions, actions, is_active)
       values ($1, $2, 'Regra fictícia', 'lead.created', '[]'::jsonb, '[]'::jsonb, true)
     on conflict (id) do nothing`,
    [REGRA, ORG],
  );
  await q(
    `insert into public.event_log (id, organization_id, event_type, entity_kind, entity_id, payload, status)
       values ($1, $3, 'lead.created', 'lead', null, '{}'::jsonb, 'done'),
              ($2, $3, 'lead.created', 'lead', null, '{}'::jsonb, 'done')
     on conflict (id) do nothing`,
    [EVENTO, OUTRO_EVENTO, ORG],
  );
});

afterAll(async () => {
  await q(`delete from public.automation_rule_event_claims where organization_id = $1`, [ORG]);
  await q(`delete from public.event_log where id in ($1, $2)`, [EVENTO, OUTRO_EVENTO]);
  await q(`delete from public.automation_rules where id = $1`, [REGRA]);
  await q(`delete from public.channel_sessions where id = $1`, [CAIXA]);
  await pool.end();
});

describe("9973: a rodada do e-mail grava só o ponteiro", () => {
  it("⭐ o portão da IA e a pausa gravados durante a leitura sobrevivem, e o ponteiro avança", async () => {
    await caixaNova();
    // Outra escrita, no meio da leitura: fecha a IA e pausa o canal.
    await q(
      `update public.channel_sessions
          set metadata = jsonb_set(jsonb_set(metadata, '{ai_gate}', '"closed"'), '{disabled}', 'true')
        where id = $1`,
      [CAIXA],
    );
    const gravou = await gravar({
      ultimaUid: 12,
      uidValidity: "1",
      ultimaLeitura: "2026-11-13T12:00:00Z",
      erro: null,
    });
    expect(gravou).toBe(true);
    const c = await canal();
    expect(c.metadata.ai_gate).toBe("closed");
    expect(c.metadata.disabled).toBe(true);
    expect(c.metadata.email).toMatchObject({
      ...CONFIG,
      ultimaUid: 12,
      ultimaLeitura: "2026-11-13T12:00:00Z",
    });
    expect(c.status).toBe("WORKING");
  });

  it("⭐ o ponteiro não troca servidor, usuário nem nome da caixa", async () => {
    await caixaNova();
    await gravar({
      ultimaUid: 13,
      imapHost: "outro.servidor.test",
      usuario: "outra@x.test",
      nome: "Outro",
    });
    const email = (await canal()).metadata.email as Record<string, unknown>;
    expect(email).toMatchObject({
      imapHost: CONFIG.imapHost,
      usuario: CONFIG.usuario,
      nome: CONFIG.nome,
      ultimaUid: 13,
    });
  });

  it("erro na leitura marca o canal como falho, com o motivo", async () => {
    await caixaNova();
    await gravar({ ultimaUid: 10, erro: "a leitura passou do prazo" });
    const c = await canal();
    expect(c.status).toBe("FAILED");
    expect(c.status_reason).toBe("email_leitura_falhou");
    expect((c.metadata.email as Record<string, unknown>).erro).toBe("a leitura passou do prazo");
  });

  it("⭐ caixa arquivada durante a leitura não volta a WORKING", async () => {
    await caixaNova();
    await q(
      `update public.channel_sessions set archived_at = now(), status = 'STOPPED' where id = $1`,
      [CAIXA],
    );
    expect(await gravar({ ultimaUid: 14, erro: null })).toBe(false);
    const c = await canal();
    expect(c.status).toBe("STOPPED");
    expect((c.metadata.email as Record<string, unknown>).ultimaUid).toBe(10);
  });

  it("⭐ caixa reconectada durante a leitura (senha cifrada nova ou outro servidor) não recebe o ponteiro velho", async () => {
    await caixaNova();
    await q(
      `update public.channel_sessions set email_password_encrypted = '\\x0909'::bytea where id = $1`,
      [CAIXA],
    );
    expect(await gravar({ ultimaUid: 15, erro: "senha recusada" })).toBe(false);
    expect((await canal()).status).toBe("WORKING");

    await caixaNova();
    expect(await gravar({ ultimaUid: 15 }, { host: "imap.antigo.test" })).toBe(false);
    expect(await gravar({ ultimaUid: 15 }, { usuario: "antigo@x.test" })).toBe(false);
    expect(((await canal()).metadata.email as Record<string, unknown>).ultimaUid).toBe(10);
  });

  it("a organização tem de ser a do canal", async () => {
    await caixaNova();
    expect(await gravar({ ultimaUid: 16 }, { org: OUTRA_ORG })).toBe(false);
  });

  it("só service_role executa; anon e authenticated não", async () => {
    const [r] = await q<{ anon: boolean; aut: boolean; srv: boolean }>(
      `select has_function_privilege('anon', 'public.fn_email_gravar_leitura(uuid,uuid,text,text,text,jsonb)', 'execute') as anon,
              has_function_privilege('authenticated', 'public.fn_email_gravar_leitura(uuid,uuid,text,text,text,jsonb)', 'execute') as aut,
              has_function_privilege('service_role', 'public.fn_email_gravar_leitura(uuid,uuid,text,text,text,jsonb)', 'execute') as srv`,
    );
    expect(r).toEqual({ anon: false, aut: false, srv: true });
  });
});

describe("9973: a reserva da regra por evento", () => {
  const reservar = (evento: string) =>
    q(
      `insert into public.automation_rule_event_claims (organization_id, rule_id, event_id)
         values ($1, $2, $3)
       on conflict (organization_id, rule_id, event_id) do nothing
       returning id`,
      [ORG, REGRA, evento],
    );

  it("⭐ a segunda reserva do mesmo (regra, evento) não entra; outro evento entra", async () => {
    expect(await reservar(EVENTO)).toHaveLength(1);
    expect(await reservar(EVENTO)).toHaveLength(0);
    expect(await reservar(OUTRO_EVENTO)).toHaveLength(1);
  });

  it("a poda do evento leva a reserva junto", async () => {
    await q(`delete from public.event_log where id = $1`, [OUTRO_EVENTO]);
    const [r] = await q<{ n: string }>(
      `select count(*)::text as n from public.automation_rule_event_claims where event_id = $1`,
      [OUTRO_EVENTO],
    );
    expect(r!.n).toBe("0");
  });

  it("só o servidor: RLS ligada, nenhuma policy, nenhum privilégio de navegador", async () => {
    const [r] = await q<{ rls: boolean; policies: string; nav: boolean; srv: boolean }>(
      `select (select relrowsecurity from pg_class where oid = 'public.automation_rule_event_claims'::regclass) as rls,
              (select count(*)::text from pg_policies where schemaname = 'public' and tablename = 'automation_rule_event_claims') as policies,
              (select bool_or(has_table_privilege(r, 'public.automation_rule_event_claims', p))
                 from unnest(array['anon','authenticated']) r, unnest(array['select','insert','update','delete']) p) as nav,
              has_table_privilege('service_role', 'public.automation_rule_event_claims', 'insert') as srv`,
    );
    expect(r).toEqual({ rls: true, policies: "0", nav: false, srv: true });
  });

  it("JWT de membro da própria organização também é recusado", () => {
    expect(() =>
      countAs(
        GOV_AGENT_A,
        `select count(*) from public.automation_rule_event_claims where organization_id = '${GOV_ORG}';`,
      ),
    ).toThrow();
  });
});
