/**
 * Lote 6 (frente lgpd-arquivos): anonimizar a EMPRESA inteira, no banco real.
 *
 *  1. Todos os contatos saem, e não metade: o lote anda por cursor de chave, e
 *     o deslocamento antigo pulava a página seguinte (cada página anonimizada
 *     sai do filtro `is_anonymized = false`). Com 130 contatos e lote de 100, o
 *     deslocamento deixava 30 vivos e dava o pedido por concluído.
 *  2. A entrada fecha ANTES do primeiro contato anonimizado: canal arquivado
 *     (é o que as portas de entrada recusam) e fonte de captação desligada.
 *  3. Depois, a entrada é recusada: a fonte de captação responde 404 e não
 *     grava contato nenhum.
 *  4. Contato vivo que sobra depois da passada não deixa o pedido terminar:
 *     ele volta para nova passada.
 *
 * O worker é o real, sobre o banco do baseline (`pgComoSupabase`). A cascata
 * de UM contato é trocada por uma marca direta no banco: ela tem seus próprios
 * invariantes, e o que se mede aqui é o laço da empresa e a ordem dele.
 */
import pg from "pg";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { pgComoSupabase } from "../pg-como-supabase";

const h = vi.hoisted(() => ({
  primeiraChamada: null as null | { canaisDePe: number; fontesAtivas: number },
  chamadas: 0,
  aoAnonimizar: null as null | (() => Promise<void>),
}));

vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => database }));
vi.mock("@/lib/audit", () => ({ audit: vi.fn(async () => undefined) }));
vi.mock("@/lib/logger", () => ({ logger: { warn: vi.fn(), error: vi.fn(), info: vi.fn() } }));
vi.mock("@/lib/lgpd/aprovacao-da-plataforma", () => ({
  exigeAprovacaoDaPlataforma: () => true,
  aprovadoPelaPlataforma: async () => true,
}));
vi.mock("@/lib/lgpd/redact-cascade", () => ({
  cascadeRedactContact: vi.fn(async (args: { organizationId: string; contactId: string }) => {
    h.chamadas += 1;
    if (h.primeiraChamada === null) {
      const canais = await pool.query(
        "select count(*)::int as n from channel_sessions where organization_id = $1 and archived_at is null",
        [args.organizationId],
      );
      const fontes = await pool.query(
        "select count(*)::int as n from webhook_sources where organization_id = $1 and is_active",
        [args.organizationId],
      );
      h.primeiraChamada = { canaisDePe: canais.rows[0].n, fontesAtivas: fontes.rows[0].n };
    }
    await pool.query(
      "update contacts set is_anonymized = true, anonymized_at = now() where organization_id = $1 and id = $2",
      [args.organizationId, args.contactId],
    );
    if (h.aoAnonimizar) await h.aoAnonimizar();
    return { alreadyAnonymized: false, counts: { contacts: 1 }, mediaPaths: [] };
  }),
}));

if (!process.env.TEST_DB_CONTAINER) throw new Error("rode via pnpm test:db");
const pool = new pg.Pool({
  host: "127.0.0.1",
  port: Number(process.env.TEST_DB_PORT ?? 54329),
  user: "postgres",
  password: "postgres",
  database: "postgres",
  max: 4,
});
const database = pgComoSupabase(pool);

import type { EventRow } from "@/lib/event-log/dispatcher";
import { processLgpdRedact } from "@/workers/lgpd-redact-worker";

const ORG = "fb620000-0000-4000-8000-0000000000a1";
const ORG_SOBRA = "fb620000-0000-4000-8000-0000000000a2";
const PEDIDO = "fb620000-0000-4000-8000-0000000000b1";
const PEDIDO_SOBRA = "fb620000-0000-4000-8000-0000000000b2";
const CANAL = "fb620000-0000-4000-8000-0000000000c1";
const FONTE = "fb620000-0000-4000-8000-0000000000d1";
const PIPELINE = "fb620000-0000-4000-8000-0000000000e1";
const ETAPA = "fb620000-0000-4000-8000-0000000000e2";
const TOKEN_DA_FONTE = "fb620000-token-da-fonte-lote6";
const TOTAL = 130;

function evento(org: string, pedido: string): EventRow {
  return {
    id: crypto.randomUUID(),
    organization_id: org,
    event_type: "lgpd.redact_received",
    entity_kind: "lgpd_request",
    entity_id: pedido,
    payload: { request_id: pedido, scope: "tenant", emergency: true },
    metadata: {},
    consumed_by: [],
    attempts: 0,
  } as EventRow;
}

async function semear(org: string, pedido: string, contatos: number, progresso: Record<string, unknown> | null) {
  await pool.query(
    "insert into organizations(id, slug, legal_name, display_name) values ($1, $2, 'Loja Lote 6', 'Loja Lote 6')",
    [org, `lote6-${org}`],
  );
  await pool.query(
    `insert into contacts(id, organization_id, name, display_name)
       select ('fb620000-0000-4000-' || $3 || '-' || lpad(g::text, 12, '0'))::uuid, $1, 'Cliente ' || g, 'Cliente ' || g
         from generate_series(1, $2) g`,
    [org, contatos, org === ORG ? "8001" : "8002"],
  );
  await pool.query(
    `insert into lgpd_requests (id, organization_id, request_type, source, status, received_at, due_at, request_payload, scope, emergency)
     values ($1, $2, 'store_redact', 'nuvemshop', 'received', now(), now() + interval '10 days', $3::jsonb, 'tenant', true)`,
    [pedido, org, JSON.stringify(progresso ? { progress: progresso } : {})],
  );
}

beforeAll(async () => {
  // Checkpoint antigo, por deslocamento: tem de ser ignorado (recomeça do início).
  await semear(ORG, PEDIDO, TOTAL, { processed: 0, batch_offset: 0, failed_contacts: [] });
  await pool.query(
    `insert into channel_sessions (id, organization_id, provider, waha_session_name, status, webhook_secret_encrypted)
     values ($1, $2, 'waha', 'lote6-sessao', 'WORKING', decode('00', 'hex'))`,
    [CANAL, ORG],
  );
  await pool.query("insert into crm_pipelines(id, organization_id, name, slug) values ($1, $2, 'Funil', 'funil')", [
    PIPELINE,
    ORG,
  ]);
  await pool.query(
    "insert into crm_stages(id, organization_id, pipeline_id, name, slug, position) values ($1, $2, $3, 'Entrada', 'entrada', 0)",
    [ETAPA, ORG, PIPELINE],
  );
  await pool.query(
    `insert into webhook_sources (id, organization_id, name, path_token, default_pipeline_id, default_stage_id)
     values ($1, $2, 'Formulário', $3, $4, $5)`,
    [FONTE, ORG, TOKEN_DA_FONTE, PIPELINE, ETAPA],
  );
  await semear(ORG_SOBRA, PEDIDO_SOBRA, 3, null);
});

afterAll(async () => {
  for (const org of [ORG, ORG_SOBRA]) {
    await pool.query("delete from lgpd_requests where organization_id = $1", [org]);
    await pool.query("delete from event_log where organization_id = $1", [org]);
    await pool.query("delete from organizations where id = $1", [org]);
  }
  await pool.end();
});

describe("anonimizar a empresa inteira", () => {
  it("fecha a entrada antes do primeiro contato e anonimiza TODOS, além do primeiro lote", async () => {
    const r = await processLgpdRedact(evento(ORG, PEDIDO));
    expect(r).toMatchObject({ status: "ok", detail: "tenant_completed" });

    // A entrada fechou antes do primeiro contato.
    expect(h.primeiraChamada).toEqual({ canaisDePe: 0, fontesAtivas: 0 });

    const vivos = await pool.query(
      "select count(*)::int as n from contacts where organization_id = $1 and not is_anonymized",
      [ORG],
    );
    expect(vivos.rows[0].n).toBe(0);
    expect(h.chamadas).toBe(TOTAL);

    const canal = await pool.query("select archived_at, status from channel_sessions where id = $1", [CANAL]);
    expect(canal.rows[0].archived_at).not.toBeNull();
    expect(canal.rows[0].status).toBe("STOPPED");

    const pedido = await pool.query("select status, result from lgpd_requests where id = $1", [PEDIDO]);
    expect(pedido.rows[0].status).toBe("completed");
    expect(pedido.rows[0].result).toMatchObject({ processed: TOTAL, failed_contacts_count: 0 });
    expect(pedido.rows[0].result.entrada_fechada).toMatchObject({ arquivados: 1 });

    const org = await pool.query("select status from organizations where id = $1", [ORG]);
    expect(org.rows[0].status).toBe("redacted");
  });

  it("depois, a fonte de captação recusa a entrada e nada é gravado", async () => {
    const { POST } = await import("@/app/api/v1/webhooks/in/[token]/route");
    const { NextRequest } = await import("next/server");
    const antes = await pool.query("select count(*)::int as n from contacts where organization_id = $1", [ORG]);
    const resposta = await POST(
      new NextRequest(`http://localhost/api/v1/webhooks/in/${TOKEN_DA_FONTE}`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ name: "Pessoa Nova", phone: "+5511900000001" }),
      }),
      { params: Promise.resolve({ token: TOKEN_DA_FONTE }) },
    );
    expect(resposta.status).toBe(404);
    const depois = await pool.query("select count(*)::int as n from contacts where organization_id = $1", [ORG]);
    expect(depois.rows[0].n).toBe(antes.rows[0].n);
  });

  it("contato vivo que sobra depois da passada faz o pedido voltar, sem concluir", async () => {
    h.primeiraChamada = null;
    let semeado = false;
    // Um contato novo chega durante a passada (atrás do cursor).
    h.aoAnonimizar = async () => {
      if (semeado) return;
      semeado = true;
      await pool.query(
        "insert into contacts(id, organization_id, name, display_name) values ($1, $2, 'Chegou agora', 'Chegou agora')",
        ["fb620000-0000-4000-8002-000000000000", ORG_SOBRA],
      );
    };
    const r = await processLgpdRedact(evento(ORG_SOBRA, PEDIDO_SOBRA));
    h.aoAnonimizar = null;
    expect(r).toMatchObject({ status: "retry", detail: "contatos_restantes" });
    const pedido = await pool.query("select status, request_payload from lgpd_requests where id = $1", [PEDIDO_SOBRA]);
    expect(pedido.rows[0].status).toBe("received");
    expect(pedido.rows[0].request_payload.progress.ultimo_id).toBeNull();
    const org = await pool.query("select status from organizations where id = $1", [ORG_SOBRA]);
    expect(org.rows[0].status).not.toBe("redacted");

    // A passada seguinte alcança quem sobrou e conclui.
    const segunda = await processLgpdRedact(evento(ORG_SOBRA, PEDIDO_SOBRA));
    expect(segunda).toMatchObject({ status: "ok", detail: "tenant_completed" });
    const vivos = await pool.query(
      "select count(*)::int as n from contacts where organization_id = $1 and not is_anonymized",
      [ORG_SOBRA],
    );
    expect(vivos.rows[0].n).toBe(0);
  });
});
