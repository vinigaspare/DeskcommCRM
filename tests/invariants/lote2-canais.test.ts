import { readFileSync } from "node:fs";
import { join } from "node:path";

import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { getLeadContext } from "@/lib/agent-engine/edge/crm/get-lead-context";

import { columnExists, sql } from "./gov-helpers";

/**
 * E-MAIL SEM PROVA DE DOMÍNIO (migration 9952), no banco.
 *
 * O e-mail que o servidor de entrada não aprovou (SPF, DKIM e DMARC sem pass
 * alinhado ao From) entra com `metadata.email.sem_prova`, e o pedido de parar dele
 * grava `conversations.email_parado_em` em vez de bloquear a ficha. Aqui se prova
 * o que o banco entrega: a coluna no baseline aplicado, o bloco igual ao da
 * migration e reaplicável, e o montador de contexto do turno da IA lendo a marca
 * da mensagem: com a última recebida sem prova, o turno não traz a ficha nem nada
 * anterior à sequência sem prova. A decisão do código está em
 * `lib/channels/email/entrada.test.ts`.
 */

const id = (n: number) => `f9000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

const ORG = id(1);
const SESSAO = id(2);

const RAIZ = join(__dirname, "..", "..");
const ABRE = "-- ---- e-mail: remetente sem prova de domínio (migration 9952) ----";
const FECHA = "-- ---- fim: e-mail: remetente sem prova de domínio (migration 9952) ----";

function bloco(texto: string): string {
  const i = texto.lastIndexOf(ABRE);
  const f = texto.indexOf(FECHA, i);
  if (i < 0 || f < 0) throw new Error("bloco da migration 9952 não encontrado");
  return texto.slice(i, f + FECHA.length);
}

const BASELINE = readFileSync(join(RAIZ, "supabase/baseline.sql"), "utf8");
const MIGRATION = readFileSync(
  join(RAIZ, "supabase/migrations/20261109220000_9952_email_remetente_sem_prova.sql"),
  "utf8",
);

beforeAll(() => {
  sql(`
    insert into public.organizations (id, slug, legal_name, display_name)
      values ('${ORG}', 'lote2-canais', 'Lote 2 Canais', 'Lote 2 Canais') on conflict do nothing;
    insert into public.channel_sessions (id, organization_id, waha_session_name, webhook_secret_encrypted)
      values ('${SESSAO}', '${ORG}', 'lote2-canais-${SESSAO}', '\\x00'::bytea) on conflict do nothing;
  `);
});

describe("a coluna da 9952 no baseline aplicado", () => {
  it("existe, e a conversa nasce sem parada", () => {
    expect(columnExists("conversations", "email_parado_em")).toBe(true);
    const r = sql(`
      insert into public.contacts (id, organization_id, name) values ('${id(3)}', '${ORG}', 'Ficha') on conflict do nothing;
      insert into public.conversations (id, organization_id, contact_id, channel_session_id, channel, status)
        values ('${id(4)}', '${ORG}', '${id(3)}', '${SESSAO}', 'email', 'open') on conflict do nothing;
      select coalesce(email_parado_em::text, 'null') from public.conversations where id = '${id(4)}';`);
    expect(r.split("\n").at(-1)).toBe("null");
  });

  it("o bloco do baseline é o da migration, e reaplicar não muda a parada gravada", () => {
    expect(bloco(BASELINE)).toBe(bloco(MIGRATION));
    const out = sql(`
      begin;
      update public.conversations set email_parado_em = '2026-11-09T12:00:00Z' where id = '${id(4)}';
      ${bloco(BASELINE)}
      ${bloco(BASELINE)}
      select email_parado_em at time zone 'UTC' from public.conversations where id = '${id(4)}';
      rollback;
    `);
    expect(out).toContain("2026-11-09 12:00:00");
  });
});

const pool = new pg.Pool({
  connectionString: `postgresql://postgres:postgres@127.0.0.1:${process.env.TEST_DB_PORT ?? 54329}/postgres`,
  max: 2,
});
afterAll(async () => {
  await pool.end();
});

type Msg = { corpo: string; minutosAtras: number; semProva: boolean; direcao?: "inbound" | "outbound" };

/** Uma conversa de e-mail com as mensagens dadas, e o contexto do turno nela. */
async function contextoDoTurno(base: number, canal: string, mensagens: Msg[]) {
  const contato = id(base);
  const conversa = id(base + 1);
  await pool.query(
    "insert into contacts(id, organization_id, name, display_name, email, tags) values ($1, $2, 'Dona da Ficha', 'Dona da Ficha', $3, '{vip}')",
    [contato, ORG, `dona-${base}@invariant.test`],
  );
  await pool.query(
    `insert into conversations(id, organization_id, contact_id, channel_session_id, channel, status, is_group)
     values ($1, $2, $3, $4, $5, 'open', false)`,
    [conversa, ORG, contato, SESSAO, canal],
  );
  for (const m of mensagens) {
    await pool.query(
      `insert into messages(organization_id, conversation_id, channel_session_id, contact_id, type, direction, status,
                            sent_via, body, sent_at, created_at, metadata)
       values ($1, $2, $3, $4, 'text', $8, 'delivered', 'external_device', $5,
               clock_timestamp() - make_interval(mins => $6), clock_timestamp() - make_interval(mins => $6), $7::jsonb)`,
      [
        ORG,
        conversa,
        SESSAO,
        contato,
        m.corpo,
        m.minutosAtras,
        JSON.stringify({ email: { assunto: "x", ...(m.semProva ? { sem_prova: true } : {}) } }),
        m.direcao ?? "inbound",
      ],
    );
  }
  const r = await getLeadContext(
    pool,
    {} as never,
    { tenantId: ORG, leadId: contato, conversationId: conversa, fuso: "America/Sao_Paulo" },
    { historyLimit: 20, maxTokens: 4000 },
  );
  if (!r.ok) throw new Error(JSON.stringify(r));
  return r;
}

describe("o contexto do turno da IA com e-mail sem prova de domínio, no banco", () => {
  it("a última recebida sem prova: nada da ficha e nada anterior à sequência sem prova", async () => {
    const r = await contextoDoTurno(100, "email", [
      { corpo: "COM_PROVA_ANTIGA", minutosAtras: 120, semProva: false },
      { corpo: "SEM_PROVA_1", minutosAtras: 30, semProva: true },
      { corpo: "SEM_PROVA_2", minutosAtras: 0, semProva: true },
    ]);
    expect(r.visitanteSemProva).toBe(true);
    expect(r.context.messages.map((m) => m.body)).toEqual(["SEM_PROVA_1", "SEM_PROVA_2"]);
    expect(r.context.contact).toMatchObject({ name: null, email: null, tags: [] });
  });

  it("CONTROLE: a última recebida com prova devolve a ficha e a conversa inteira", async () => {
    const r = await contextoDoTurno(200, "email", [
      { corpo: "SEM_PROVA", minutosAtras: 60, semProva: true },
      { corpo: "COM_PROVA", minutosAtras: 0, semProva: false },
    ]);
    expect(r.visitanteSemProva).toBeUndefined();
    expect(r.context.messages.map((m) => m.body)).toEqual(["SEM_PROVA", "COM_PROVA"]);
    expect(r.context.contact.name).toBe("Dona da Ficha");
  });

  it("CONTROLE: e-mail antigo, sem a marca, segue como sempre", async () => {
    const r = await contextoDoTurno(300, "email", [{ corpo: "ANTIGO", minutosAtras: 0, semProva: false }]);
    expect(r.visitanteSemProva).toBeUndefined();
    expect(r.context.contact.tags).toEqual(["vip"]);
  });

  it("CONTROLE: a marca só vale em conversa de e-mail", async () => {
    const r = await contextoDoTurno(400, "whatsapp", [{ corpo: "WHATS", minutosAtras: 0, semProva: true }]);
    expect(r.visitanteSemProva).toBeUndefined();
  });
});
