// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Chat do site parado (migration 9949): o visitante sem prova de posse pediu para
 * parar, e o pedido vale só para o chat do site daquele contato.
 *
 *   - o envio (`sendMessageHandler`, porta de saída da equipe, da automação, do
 *     MCP e da IA) recusa responder na conversa do site parada;
 *   - a recusa é terminal e NÃO vira veto do contato no agente: um 403 comum
 *     vira `vetoed` no ledger, e `blocked` cancela os follow-ups do contato em
 *     todos os canais, o que o pedido deste visitante não autoriza.
 *
 * Controle: conversa do site sem parada e conversa de outro canal não são tocadas.
 */

const parada = vi.hoisted(() => ({ linhas: [] as Array<Record<string, unknown>>, consultas: 0 }));

vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => {
    const filtros: Array<(l: Record<string, unknown>) => boolean> = [];
    const q = {
      select: () => q,
      eq: (c: string, v: unknown) => (filtros.push((l) => l[c] === v), q),
      not: (c: string, _op: string, v: unknown) => (filtros.push((l) => (l[c] ?? null) !== v), q),
      limit: async () => ({ data: parada.linhas.filter((l) => filtros.every((f) => f(l))), error: null }),
    };
    return {
      from: (tabela: string) => {
        if (tabela !== "site_chat_visitors") throw new Error(`tabela inesperada no admin: ${tabela}`);
        parada.consultas += 1;
        return q;
      },
    };
  },
}));

import { sendMessageHandler } from "@/app/api/v1/messages/_handler";
import { sendWithLedger } from "@/lib/agent-engine/edge/crm/send-ledger";
import type { HandlerCtx } from "@/lib/api/handlers/types";
import { ApiError } from "@/lib/api/types";
import { ChatDoSiteParadoError } from "@/lib/channels/site/parada";
import type { SendMessageInput } from "@/lib/schemas";
import { criarDubleDoHandler } from "@/tests/helpers/duble-do-handler";

const ORG = "f6000000-0000-4000-8000-0000000000a1";
const CONV = "f6000000-0000-4000-8000-0000000000a2";
const CONTACT = "f6000000-0000-4000-8000-0000000000a3";
const SESSION = "f6000000-0000-4000-8000-0000000000a4";
const USER = "f6000000-0000-4000-8000-0000000000a5";

function conversa(provider: string) {
  return {
    id: CONV,
    organization_id: ORG,
    contact_id: CONTACT,
    channel_session_id: SESSION,
    is_group: false,
    group_chat_id: null,
    bot_silenced_until: null,
    provider_conversation_id: null,
    last_inbound_at: new Date().toISOString(),
    contacts: { phone_number: "+5511999999999", wa_identity: null, wa_lid: null, is_blocked: false, is_personal: false },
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
  parada.linhas = [];
  parada.consultas = 0;
});

describe("o envio na conversa do site parada", () => {
  it("é recusado para a equipe e para a IA, com a recusa própria e terminal", async () => {
    parada.linhas = [{ organization_id: ORG, conversation_id: CONV, parado_em: "2026-11-09T12:00:00Z" }];
    for (const actor of [
      { type: "user", id: USER },
      { type: "ai_agent", id: "ag-1", role: "agent" },
    ] as HandlerCtx["actor"][]) {
      const err = await erroDoEnvio("site", actor);
      expect(err).toBeInstanceOf(ChatDoSiteParadoError);
      expect((err as ApiError).status).toBe(403);
      expect((err as ChatDoSiteParadoError).terminal).toBe(true);
      expect((err as ApiError).message).toMatch(/chat do site/);
    }
  });

  it("a parada de OUTRA conversa ou de outra empresa não recusa esta", async () => {
    parada.linhas = [
      { organization_id: ORG, conversation_id: "f6000000-0000-4000-8000-0000000000ff", parado_em: "2026-11-09T12:00:00Z" },
      { organization_id: "f6000000-0000-4000-8000-0000000000fe", conversation_id: CONV, parado_em: "2026-11-09T12:00:00Z" },
      { organization_id: ORG, conversation_id: CONV, parado_em: null },
    ];
    const err = await erroDoEnvio("site", { type: "user", id: USER });
    expect(err).not.toBeInstanceOf(ChatDoSiteParadoError);
    expect(parada.consultas).toBe(1);
  });

  it("controle: conversa de outro canal nem consulta a parada", async () => {
    parada.linhas = [{ organization_id: ORG, conversation_id: CONV, parado_em: "2026-11-09T12:00:00Z" }];
    const err = await erroDoEnvio("zernio", { type: "user", id: USER });
    expect(err).not.toBeInstanceOf(ChatDoSiteParadoError);
    expect(parada.consultas).toBe(0);
  });
});

describe("no ledger do agente, a recusa do chat parado não é veto do contato", () => {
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
      throw new ChatDoSiteParadoError("req");
    });
    await expect(sendWithLedger(db, intent, send)).rejects.toBeInstanceOf(ChatDoSiteParadoError);
    expect(db.update).not.toHaveBeenCalled();
  });

  it("controle: o 403 do contato bloqueado segue virando blocked", async () => {
    const db = store();
    const send = vi.fn(async () => {
      throw new ApiError(403, "forbidden", undefined, "req");
    });
    expect((await sendWithLedger(db, intent, send)).kind).toBe("blocked");
  });
});
