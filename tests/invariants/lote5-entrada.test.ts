import { readFileSync } from "node:fs";
import { join } from "node:path";

import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { garantirLeadDaConversa } from "@/lib/leads/nascimento-do-lead";

import { pgComoSupabase } from "../pg-como-supabase";
import { sql } from "./gov-helpers";

/**
 * Lote 5 da auditoria, frente "entrada", no banco de verdade.
 *
 * Item 26: o `external_id` do webhook de entrada é único por FONTE, e as outras
 * origens seguem com a regra de sempre. Item 24: o negócio de quem ligou de
 * número que ninguém conferiu nasce, e o `lead.created` dele diz que o telefone
 * não foi conferido (é o que o gatilho "Lead criado" do follow-up lê).
 */
const id = (n: number) => `fa510000-0000-4000-8000-${String(n).padStart(12, "0")}`;

const ORG = id(1);
const PIPELINE = id(2);
const STAGE = id(3);
const FONTE_1 = id(4);
const FONTE_2 = id(5);
const FONTE_3 = id(6);
const FONTE_4 = id(7);

const RAIZ = join(__dirname, "..", "..");
const ABRE = "-- ---- external_id do webhook de entrada por fonte (migration 9967) ----";
const FECHA = "-- ---- fim: external_id do webhook de entrada por fonte (migration 9967) ----";

function bloco(texto: string): string {
  const i = texto.lastIndexOf(ABRE);
  const f = texto.indexOf(FECHA, i);
  if (i < 0 || f < 0) throw new Error("bloco da migration 9967 não encontrado");
  return texto.slice(i, f + FECHA.length);
}

const BASELINE = readFileSync(join(RAIZ, "supabase/baseline.sql"), "utf8");
const MIGRATION = readFileSync(
  join(RAIZ, "supabase/migrations/20261112110000_9967_external_id_do_webhook_por_fonte.sql"),
  "utf8",
);

function recusa(fn: () => unknown): string {
  try {
    fn();
    return "passou";
  } catch (err) {
    return String((err as { stderr?: string }).stderr ?? err);
  }
}

const card = (nome: string, source: string, externo: string, fonte: string | null) =>
  `insert into public.crm_leads (organization_id, pipeline_id, stage_id, title, source, external_id, webhook_source_id)
   values ('${ORG}', '${PIPELINE}', '${STAGE}', '${nome}', '${source}', '${externo}', ${fonte ? `'${fonte}'` : "null"})`;

const pool = new pg.Pool({
  connectionString: `postgresql://postgres:postgres@127.0.0.1:${process.env.TEST_DB_PORT ?? 54329}/postgres`,
  max: 3,
});
const db = pgComoSupabase(pool);

beforeAll(() => {
  sql(`
    insert into public.organizations (id, slug, legal_name, display_name)
      values ('${ORG}', 'lote5-entrada', 'Entrada LTDA', 'Entrada') on conflict (id) do nothing;
    insert into public.crm_pipelines (id, organization_id, name, slug)
      values ('${PIPELINE}', '${ORG}', 'Entrada', 'lote5-entrada') on conflict do nothing;
    insert into public.crm_stages (id, organization_id, pipeline_id, name, slug, position)
      values ('${STAGE}', '${ORG}', '${PIPELINE}', 'Novo', 'novo', 1000) on conflict do nothing;
    insert into public.webhook_sources (id, organization_id, name, path_token, default_pipeline_id, default_stage_id) values
      ('${FONTE_1}', '${ORG}', 'Loja', 'lote5-entrada-1', '${PIPELINE}', '${STAGE}'),
      ('${FONTE_2}', '${ORG}', 'Agenda', 'lote5-entrada-2', '${PIPELINE}', '${STAGE}'),
      ('${FONTE_3}', '${ORG}', 'Antiga A', 'lote5-entrada-3', '${PIPELINE}', '${STAGE}'),
      ('${FONTE_4}', '${ORG}', 'Antiga B', 'lote5-entrada-4', '${PIPELINE}', '${STAGE}')
    on conflict do nothing;
  `);
}, 60_000);

afterAll(async () => pool.end());

describe("o bloco da 9967", () => {
  it("é o mesmo no baseline e na migration, e reaplica sem erro", () => {
    expect(bloco(BASELINE)).toBe(bloco(MIGRATION));
    sql(`begin; ${bloco(BASELINE)} ${bloco(BASELINE)} rollback;`);
  });

  it("os índices ficam na forma nova", () => {
    const definicoes = sql(`
      select indexname || ' => ' || indexdef from pg_indexes
       where schemaname = 'public' and tablename = 'crm_leads'
         and indexname in ('uniq_crm_leads_org_source_external', 'uniq_crm_leads_org_webhook_fonte_external',
                           'crm_leads_webhook_sem_fonte_external_idx')
       order by indexname;
    `);
    expect(definicoes).toContain("uniq_crm_leads_org_webhook_fonte_external => CREATE UNIQUE INDEX");
    expect(definicoes).toMatch(/uniq_crm_leads_org_source_external => CREATE UNIQUE INDEX .*source <> 'webhook'/);
    expect(definicoes).toMatch(/crm_leads_webhook_sem_fonte_external_idx => CREATE INDEX/);
  });

  it("o clone com o índice antigo e dado repetido sai na forma nova, sem perder card", () => {
    const out = sql(`
      begin;
      drop index public.uniq_crm_leads_org_source_external;
      drop index public.uniq_crm_leads_org_webhook_fonte_external;
      create unique index uniq_crm_leads_org_source_external on public.crm_leads (organization_id, source, external_id)
        where external_id is not null and organization_id <> '${ORG}';
      ${card("Repetido A", "whatsapp", "rep-1", null)};
      ${card("Repetido B", "whatsapp", "rep-1", null)};
      ${bloco(BASELINE)}
      select count(*) || '|' || count(external_id) from public.crm_leads where organization_id = '${ORG}' and title like 'Repetido %';
      rollback;
    `);
    // O psql imprime o rótulo de cada comando (UPDATE, CREATE INDEX, ROLLBACK):
    // a contagem é a linha com a barra.
    expect(out.split("\n").filter((l) => l.includes("|"))).toEqual(["2|1"]);
  });
});

describe("o external_id do webhook é de cada fonte", () => {
  it("duas fontes com o mesmo id têm cada uma o seu card", () => {
    expect(
      recusa(() =>
        sql(`begin; ${card("Fonte 1", "webhook", "pedido-1", FONTE_1)}; ${card("Fonte 2", "webhook", "pedido-1", FONTE_2)}; rollback;`),
      ),
    ).toBe("passou");
  });

  it("a mesma fonte não repete o id", () => {
    expect(
      recusa(() =>
        sql(`begin; ${card("Fonte 1", "webhook", "pedido-2", FONTE_1)}; ${card("De novo", "webhook", "pedido-2", FONTE_1)}; rollback;`),
      ),
    ).toMatch(/uniq_crm_leads_org_webhook_fonte_external/);
  });

  it("as outras origens seguem únicas por organização e origem", () => {
    expect(
      recusa(() =>
        sql(`begin; ${card("Zap A", "whatsapp", "pedido-3", null)}; ${card("Zap B", "whatsapp", "pedido-3", null)}; rollback;`),
      ),
    ).toMatch(/uniq_crm_leads_org_source_external/);
  });

  it("apagar duas fontes que usaram o mesmo id não falha", () => {
    expect(
      recusa(() =>
        sql(`
          begin;
          ${card("Antiga A", "webhook", "pedido-4", FONTE_3)};
          ${card("Antiga B", "webhook", "pedido-4", FONTE_4)};
          delete from public.webhook_sources where id in ('${FONTE_3}', '${FONTE_4}');
          rollback;
        `),
      ),
    ).toBe("passou");
  });
});

describe("o negócio de quem ligou de número que ninguém conferiu", () => {
  async function contato(origem: "voip" | "whatsapp"): Promise<string> {
    const { rows } = await pool.query<{ id: string }>(
      `insert into contacts (organization_id, phone_number, source, source_metadata)
       values ($1, $2, $3, $4) returning id`,
      [
        ORG,
        `+55119${String(Math.floor(Math.random() * 1e8)).padStart(8, "0")}`,
        origem,
        origem === "voip" ? { origem: "chamada_recebida" } : {},
      ],
    );
    return rows[0]!.id;
  }

  async function metadataDoLeadCreated(contactId: string) {
    const r = await garantirLeadDaConversa(db, {
      organizationId: ORG,
      contactId,
      conversationId: id(900 + Math.floor(Math.random() * 99)),
      nomeDoContato: null,
      origem: { rotulo: "telefone", source: "voip", motivo: "primeira ligação recebida" },
    });
    expect(r.criado, JSON.stringify(r)).toBe(true);
    if (!r.criado) return null;
    const { rows } = await pool.query<{ metadata: Record<string, unknown> }>(
      `select metadata from event_log where organization_id = $1 and event_type = 'lead.created' and entity_id = $2`,
      [ORG, r.leadId],
    );
    return rows[0]?.metadata ?? null;
  }

  it("nasce, e o lead.created diz que o telefone não foi conferido", async () => {
    const meta = await metadataDoLeadCreated(await contato("voip"));
    expect(meta).toMatchObject({ source: "nascimento-da-conversa", telefone_verificado: false });
  });

  it("controle: quem já falou numa ligação atendida não leva a marca", async () => {
    const c = await contato("voip");
    await pool.query(
      `insert into voice_calls (organization_id, contact_id, provider, direction, status, peer_phone, answered_at, ended_at, transcript)
       values ($1, $2, 'sip', 'inbound', 'ended', '+5511900000000', now(), now(), $3)`,
      [ORG, c, JSON.stringify([{ speaker: "agent", text: "Olá" }, { speaker: "customer", text: "quero um orçamento" }])],
    );
    const meta = await metadataDoLeadCreated(c);
    expect(meta).toMatchObject({ source: "nascimento-da-conversa" });
    expect(meta).not.toHaveProperty("telefone_verificado");
  });
});
