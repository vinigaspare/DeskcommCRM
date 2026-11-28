/**
 * PASSAGEM PELO HORÁRIO DA EQUIPE — a varredura da abertura e a atribuição.
 *
 * Pedido da editora (27/11/2026): o agente no modo `fora` atende só fora do
 * horário da equipe; no horário dela, a conversa que ficou sem desfecho vai
 * para a equipe — para a DONA DO CARD quando o card tem dona, para o rodízio
 * do setor quando não tem. Este arquivo mede, no banco de verdade:
 *
 *   1. terça 10h: a conversa sem desfecho com card da SDR vai para ela
 *      (`force_human`, conversa com dono, passagem `horario_da_equipe`);
 *   2. a conversa cujo card está numa etapa de desfecho fica com a IA;
 *   3. a conversa sem dona no card ganha o setor e o pedido de rodízio;
 *   4. terça 20h (equipe fechada) ninguém é passado;
 *   5. organização sem a regra ligada: a passagem deixa a conversa sem dono,
 *      como sempre (`atribuirNaPassagem` desligada).
 */
import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { atribuirNaPassagem } from "@/lib/agent-engine/agent/atribuicao-na-passagem";
import { passarNaAberturaDaEquipe } from "@/lib/agent-engine/agent/passagem-na-abertura";

import { sql } from "./gov-helpers";

const ORG = "dfdf0000-0000-4000-8000-000000000001";
const SDR = "dfdf1111-0000-4000-8000-000000000001";
const SESSAO = "dfdf2222-0000-4000-8000-000000000001";
const FUNIL = "dfdf5555-0000-4000-8000-000000000001";
const ETAPA_ENTRADA = "dfdf5555-0000-4000-8000-000000000002";
const ETAPA_REUNIAO = "dfdf5555-0000-4000-8000-000000000003";
const SETOR = "dfdf7777-0000-4000-8000-000000000001";
const AGENTE = "dfdf8888-0000-4000-8000-000000000001";
const VERSAO = "dfdf8888-0000-4000-8000-000000000002";

const CT_DONA = "dfdf3333-0000-4000-8000-000000000001";
const CT_REUNIAO = "dfdf3333-0000-4000-8000-000000000002";
const CT_SEM_DONA = "dfdf3333-0000-4000-8000-000000000003";
const CV_DONA = "dfdf4444-0000-4000-8000-000000000001";
const CV_REUNIAO = "dfdf4444-0000-4000-8000-000000000002";
const CV_SEM_DONA = "dfdf4444-0000-4000-8000-000000000003";

const ORG_DESLIGADA = "dfdf0000-0000-4000-8000-000000000002";
const CT_DESLIGADA = "dfdf3333-0000-4000-8000-000000000009";
const CV_DESLIGADA = "dfdf4444-0000-4000-8000-000000000009";
const SESSAO_DESLIGADA = "dfdf2222-0000-4000-8000-000000000009";

const PORTA = process.env.TEST_DB_PORT ?? "54329";
const pool = new pg.Pool({
  connectionString: `postgres://postgres:postgres@127.0.0.1:${PORTA}/postgres`,
  max: 2,
});

const logMudo = {
  debug: () => undefined,
  info: () => undefined,
  warn: () => undefined,
  error: () => undefined,
} as unknown as Parameters<typeof passarNaAberturaDaEquipe>[2];

/** 01/12/2026 é terça-feira. */
const TERCA_10H = new Date("2026-12-01T10:00:00-03:00");
const TERCA_20H = new Date("2026-12-01T20:00:00-03:00");

const TRIGGER = JSON.stringify({
  events: ["message"],
  filters: {
    ignore_groups: true,
    ignore_self: true,
    keyword_regex: null,
    business_hours: {
      timezone: "America/Sao_Paulo",
      start: "08:00",
      end: "18:00",
      weekdays: [1, 2, 3, 4, 5],
      modo: "fora",
      feriados: ["12-25"],
      passagem_na_abertura: { ligada: true, etapas_que_ficam: [ETAPA_REUNIAO] },
    },
  },
  concurrency: "one_per_conversation",
});

beforeAll(async () => {
  sql(`
    insert into auth.users (id, email) values ('${SDR}', 'sdr-horario@invariant.test') on conflict do nothing;
    insert into public.organizations (id, slug, legal_name, display_name, settings) values
      ('${ORG}', 'horario-equipe', 'Horario Equipe', 'Horario Equipe',
       '{"routing": {"passagem_da_ia": {"dono_do_card": true, "setor_id": "${SETOR}"}}}'::jsonb),
      ('${ORG_DESLIGADA}', 'horario-desligada', 'Horario Desligada', 'Horario Desligada', '{}'::jsonb)
      on conflict do nothing;
    insert into public.user_organizations (user_id, organization_id, role, accepted_at)
      values ('${SDR}', '${ORG}', 'agent', now()) on conflict do nothing;
    do $h$ begin
      insert into public.channel_sessions (id, organization_id, waha_session_name, webhook_secret_encrypted) values
        ('${SESSAO}', '${ORG}', 'horario-equipe', '\\x00'::bytea),
        ('${SESSAO_DESLIGADA}', '${ORG_DESLIGADA}', 'horario-desligada', '\\x00'::bytea);
    exception when unique_violation then null; end $h$;
    insert into public.attendant_sectors (id, organization_id, name) values ('${SETOR}', '${ORG}', 'SDRs')
      on conflict do nothing;
    insert into public.crm_pipelines (id, organization_id, name, slug) values ('${FUNIL}', '${ORG}', 'Catarina', 'catarina')
      on conflict do nothing;
    insert into public.crm_stages (id, organization_id, pipeline_id, name, slug, position) values
      ('${ETAPA_ENTRADA}', '${ORG}', '${FUNIL}', 'Chegada', 'chegada', 1000),
      ('${ETAPA_REUNIAO}', '${ORG}', '${FUNIL}', 'Reuniao', 'reuniao', 2000)
      on conflict do nothing;
    insert into public.contacts (id, organization_id, display_name) values
      ('${CT_DONA}', '${ORG}', 'Com dona'),
      ('${CT_REUNIAO}', '${ORG}', 'Com reuniao'),
      ('${CT_SEM_DONA}', '${ORG}', 'Sem dona'),
      ('${CT_DESLIGADA}', '${ORG_DESLIGADA}', 'Desligada')
      on conflict do nothing;
    insert into public.conversations (id, organization_id, contact_id, channel_session_id, status) values
      ('${CV_DONA}', '${ORG}', '${CT_DONA}', '${SESSAO}', 'ai_handling'),
      ('${CV_REUNIAO}', '${ORG}', '${CT_REUNIAO}', '${SESSAO}', 'ai_handling'),
      ('${CV_SEM_DONA}', '${ORG}', '${CT_SEM_DONA}', '${SESSAO}', 'ai_handling'),
      ('${CV_DESLIGADA}', '${ORG_DESLIGADA}', '${CT_DESLIGADA}', '${SESSAO_DESLIGADA}', 'ai_handling')
      on conflict do nothing;
    insert into public.crm_leads (organization_id, pipeline_id, stage_id, contact_id, title, status, owner_user_id) values
      ('${ORG}', '${FUNIL}', '${ETAPA_ENTRADA}', '${CT_DONA}', 'Card da SDR', 'open', '${SDR}'),
      ('${ORG}', '${FUNIL}', '${ETAPA_REUNIAO}', '${CT_REUNIAO}', 'Card com reuniao', 'open', null),
      ('${ORG}', '${FUNIL}', '${ETAPA_ENTRADA}', '${CT_SEM_DONA}', 'Card sem dona', 'open', null);
    insert into public.ai_agents (id, organization_id, name, system_prompt, is_active)
      values ('${AGENTE}', '${ORG}', 'Catarina', 'p', true) on conflict do nothing;
    insert into public.ai_agent_versions
      (id, organization_id, agent_id, version_number, system_prompt, provider, model, channel_session_id, status, trigger_config, pipeline_ids)
      values ('${VERSAO}', '${ORG}', '${AGENTE}', 1, 'p', 'anthropic', 'claude-sonnet-4-6', '${SESSAO}', 'published',
              '${TRIGGER}'::jsonb, array['${FUNIL}']::uuid[])
      on conflict do nothing;
    update public.ai_agents set published_version_id = '${VERSAO}' where id = '${AGENTE}';
  `);
  const { rows } = await pool.query<{ n: string }>(
    `select count(*)::text as n from organizations where id = $1`,
    [ORG],
  );
  if (rows[0]?.n !== "1") throw new Error(`o pool não está no banco da semente (porta ${PORTA})`);
});

afterAll(async () => {
  await pool.end();
});

async function conversa(id: string) {
  const { rows } = await pool.query<{
    assigned_to_user_id: string | null;
    sector_id: string | null;
    status: string;
  }>(`select assigned_to_user_id, sector_id, status from conversations where id = $1`, [id]);
  return rows[0];
}

async function forceHuman(contato: string): Promise<boolean> {
  const { rows } = await pool.query<{ force_human: boolean }>(
    `select force_human from contacts where id = $1`,
    [contato],
  );
  return rows[0]?.force_human === true;
}

describe("passagem pelo horário da equipe", () => {
  it("terça 20h, equipe fechada: ninguém é passado", async () => {
    const r = await passarNaAberturaDaEquipe(pool, TERCA_20H, logMudo);
    expect(r.passadas).toBe(0);
    expect(await forceHuman(CT_DONA)).toBe(false);
  });

  it("terça 10h: sem desfecho vai para a dona do card; reunião fica; sem dona vai para o setor", async () => {
    const r = await passarNaAberturaDaEquipe(pool, TERCA_10H, logMudo);
    expect(r).toMatchObject({ agentes: 1, passadas: 2, falhas: 0 });

    expect(await forceHuman(CT_DONA)).toBe(true);
    expect(await conversa(CV_DONA)).toMatchObject({ assigned_to_user_id: SDR, status: "claimed" });

    expect(await forceHuman(CT_REUNIAO)).toBe(false);
    expect(await conversa(CV_REUNIAO)).toMatchObject({
      assigned_to_user_id: null,
      status: "ai_handling",
    });

    expect(await forceHuman(CT_SEM_DONA)).toBe(true);
    expect(await conversa(CV_SEM_DONA)).toMatchObject({
      assigned_to_user_id: null,
      sector_id: SETOR,
    });
    const pedido = await pool.query(
      `select 1 from event_log where organization_id = $1 and event_type = 'conversation.routing_requested' and entity_id = $2`,
      [ORG, CV_SEM_DONA],
    );
    expect(pedido.rowCount).toBe(1);

    const passagens = await pool.query<{ motivo_codigo: string; origem: string }>(
      `select motivo_codigo, origem from passagens_de_atendimento where organization_id = $1`,
      [ORG],
    );
    expect(passagens.rows).toEqual([
      { motivo_codigo: "horario_da_equipe", origem: "runtime_nativo" },
      { motivo_codigo: "horario_da_equipe", origem: "runtime_nativo" },
    ]);
  });

  it("segunda rodada não passa de novo (o force_human tira da varredura)", async () => {
    const r = await passarNaAberturaDaEquipe(pool, TERCA_10H, logMudo);
    expect(r.passadas).toBe(0);
  });

  it("quem cuida dos casos: passagem pela conversa vai para ela; a do horário e a do card movido não", async () => {
    const CT = "dfdf3333-0000-4000-8000-000000000010";
    const CT2 = "dfdf3333-0000-4000-8000-000000000011";
    const CT3 = "dfdf3333-0000-4000-8000-000000000012";
    const CV1 = "dfdf4444-0000-4000-8000-000000000010";
    const CV2 = "dfdf4444-0000-4000-8000-000000000011";
    const CV3 = "dfdf4444-0000-4000-8000-000000000012";
    sql(`
      update public.organizations
         set settings = '{"routing": {"passagem_da_ia": {"dono_do_card": true, "setor_id": "${SETOR}", "usuario_dos_casos": "${SDR}"}}}'::jsonb
       where id = '${ORG}';
      insert into public.contacts (id, organization_id, display_name) values
        ('${CT}', '${ORG}', 'Casos 1'), ('${CT2}', '${ORG}', 'Casos 2'), ('${CT3}', '${ORG}', 'Casos 3') on conflict do nothing;
      insert into public.conversations (id, organization_id, contact_id, channel_session_id, status) values
        ('${CV1}', '${ORG}', '${CT}', '${SESSAO}', 'ai_handling'),
        ('${CV2}', '${ORG}', '${CT2}', '${SESSAO}', 'ai_handling'),
        ('${CV3}', '${ORG}', '${CT3}', '${SESSAO}', 'ai_handling')
        on conflict do nothing;
    `);
    const ids = (ct: string, cv: string) => ({ tenantId: ORG, leadId: ct, conversationId: cv });
    expect(await atribuirNaPassagem(pool, ids(CT, CV1), logMudo, "requested_human")).toBe("usuario_dos_casos");
    expect(await conversa(CV1)).toMatchObject({ assigned_to_user_id: SDR });
    expect(await atribuirNaPassagem(pool, ids(CT2, CV2), logMudo, "horario_da_equipe")).toBe("setor");
    expect(await conversa(CV2)).toMatchObject({ assigned_to_user_id: null, sector_id: SETOR });
    expect(await atribuirNaPassagem(pool, ids(CT3, CV3), logMudo, "critical_stage")).toBe("setor");
  });

  it("organização sem a regra: a atribuição fica desligada e a conversa segue sem dono", async () => {
    const d = await atribuirNaPassagem(
      pool,
      { tenantId: ORG_DESLIGADA, leadId: CT_DESLIGADA, conversationId: CV_DESLIGADA },
      logMudo,
    );
    expect(d).toBe("desligada");
    expect(await conversa(CV_DESLIGADA)).toMatchObject({
      assigned_to_user_id: null,
      sector_id: null,
    });
  });
});
