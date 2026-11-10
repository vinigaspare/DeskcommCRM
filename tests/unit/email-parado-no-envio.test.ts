// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * E-mail parado (migration 9952): o remetente sem prova de domínio pediu para
 * parar, e o pedido vale só para o e-mail daquela conversa.
 *
 *   - o envio (`sendMessageHandler`, porta de saída da equipe, da automação, do
 *     MCP e da IA) recusa responder na conversa de e-mail parada;
 *   - a recusa é terminal e NÃO vira veto do contato no agente.
 *
 * Controle: conversa de e-mail sem parada e conversa de outro canal.
 */

const parada = vi.hoisted(() => ({ paradoEm: null as string | null, consultas: 0, tabelas: [] as string[] }));

vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    from: (tabela: string) => {
      parada.tabelas.push(tabela);
      if (tabela !== "conversations") throw new Error(`tabela inesperada no admin: ${tabela}`);
      parada.consultas += 1;
      const q = {
        select: () => q,
        eq: () => q,
        maybeSingle: async () => ({ data: { email_parado_em: parada.paradoEm }, error: null }),
      };
      return q;
    },
  }),
}));

import { sendMessageHandler } from "@/app/api/v1/messages/_handler";
import { sendWithLedger } from "@/lib/agent-engine/edge/crm/send-ledger";
import type { HandlerCtx } from "@/lib/api/handlers/types";
import type { ApiError } from "@/lib/api/types";
import { EmailParadoError } from "@/lib/channels/email/parada";
import type { SendMessageInput } from "@/lib/schemas";
import { criarDubleDoHandler } from "@/tests/helpers/duble-do-handler";

const ORG = "f9000000-0000-4000-8000-0000000000a1";
const CONV = "f9000000-0000-4000-8000-0000000000a2";
const CONTACT = "f9000000-0000-4000-8000-0000000000a3";
const SESSION = "f9000000-0000-4000-8000-0000000000a4";
const USER = "f9000000-0000-4000-8000-0000000000a5";

function conversa(provider: string) {
  return {
    id: CONV,
    organization_id: ORG,
    contact_id: CONTACT,
    channel_session_id: SESSION,
    is_group: false,
    group_chat_id: null,
    bot_silenced_until: null,
    provider_conversation_id: "ana@cliente.com.br",
    last_inbound_at: new Date().toISOString(),
    contacts: { phone_number: null, email: "ana@cliente.com.br", wa_identity: null, wa_lid: null, is_blocked: false, is_personal: false },
    channel_sessions: { provider, status: "WORKING", archived_at: null },
  };
}

async function erroDoEnvio(provider: string, actor: HandlerCtx["actor"]) {
  const { supabase } = criarDubleDoHandler({ conversation: conversa(provider) });
  const ctx: HandlerCtx = { organization_id: ORG, actor, requestId: "req-1" };
  return sendMessageHandler(supabase, ctx, { conversation_id: CONV, type: "text", body: "oi" } as SendMessageInput).then(
    () => null,
    (e: unknown) => e,
  );
}

beforeEach(() => {
  parada.paradoEm = null;
  parada.consultas = 0;
  parada.tabelas = [];
});

describe("o envio na conversa de e-mail parada", () => {
  it("é recusado para a equipe e para a IA, com a recusa própria e terminal", async () => {
    parada.paradoEm = "2026-11-09T12:00:00Z";
    for (const actor of [
      { type: "user", id: USER },
      { type: "ai_agent", id: "ag-1", role: "agent" },
    ] as HandlerCtx["actor"][]) {
      const err = await erroDoEnvio("email", actor);
      expect(err).toBeInstanceOf(EmailParadoError);
      expect((err as ApiError).status).toBe(403);
      expect((err as EmailParadoError).terminal).toBe(true);
    }
  });

  it("CONTROLE: sem parada, a conversa de e-mail não é recusada por ela", async () => {
    const err = await erroDoEnvio("email", { type: "user", id: USER });
    expect(err).not.toBeInstanceOf(EmailParadoError);
    expect(parada.consultas).toBe(1);
  });

  it("CONTROLE: conversa de outro canal nem consulta a parada do e-mail", async () => {
    parada.paradoEm = "2026-11-09T12:00:00Z";
    const err = await erroDoEnvio("zernio", { type: "user", id: USER });
    expect(err).not.toBeInstanceOf(EmailParadoError);
    expect(parada.tabelas).not.toContain("conversations");
  });
});

describe("no ledger do agente, a recusa do e-mail parado não é veto do contato", () => {
  const intent = { tenantId: "org", leadId: "contact", jobId: "job", seq: 1, body: "oi" };
  const store = () => ({
    create: vi.fn(async () => "ledger-novo"),
    find: vi.fn(async () => null),
    rotate: vi.fn(async () => "x"),
    message: vi.fn(async () => null),
    update: vi.fn(async () => {}),
  });

  it("o erro sobe e o ledger NÃO vira vetoed", async () => {
    const db = store();
    const send = vi.fn(async () => {
      throw new EmailParadoError("req");
    });
    await expect(sendWithLedger(db, intent, send)).rejects.toBeInstanceOf(EmailParadoError);
    expect(db.update).not.toHaveBeenCalled();
  });
});
