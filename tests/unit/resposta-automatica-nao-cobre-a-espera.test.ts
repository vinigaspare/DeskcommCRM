/**
 * A MENSAGEM AUTOMÁTICA NÃO É ATENDIMENTO.
 *
 * O envio pelo CRM zera a espera da Fila e as não lidas, porque ele é uma resposta.
 * A resposta de fora do horário e o menu de filas passam pela mesma porta e não
 * respondem nada: sem `naoCobreAEspera`, a conversa de quem ninguém atendeu sairia
 * do topo da Fila e o badge de não lida sumiria às 3h da manhã.
 */
import { describe, expect, it, vi } from "vitest";

import { sendMessageHandler } from "@/app/api/v1/messages/_handler";
import type { HandlerCtx } from "@/lib/api/handlers/types";
import type { SendMessageInput } from "@/lib/schemas";
import { criarDubleDoHandler } from "@/tests/helpers/duble-do-handler";

vi.mock("@/lib/audit", () => ({ audit: vi.fn(async () => {}) }));

const ORG = "11111111-1111-4111-8111-111111111111";
const CONV = "22222222-2222-4222-8222-222222222222";
const ENTRADA = "2026-11-04T04:30:00.000Z";

function duble() {
  return criarDubleDoHandler({
    conversation: {
      id: CONV,
      organization_id: ORG,
      contact_id: "33333333-3333-4333-8333-333333333333",
      channel_session_id: "44444444-4444-4444-8444-444444444444",
      is_group: false,
      group_chat_id: null,
      last_inbound_at: ENTRADA,
      contacts: { phone_number: "+5511999999999", wa_identity: null, wa_lid: null, is_blocked: false },
      channel_sessions: { provider: "waha", waha_session_name: "default", status: "WORKING", archived_at: null },
    },
  });
}

const ctx = (extra: Partial<HandlerCtx>): HandlerCtx => ({
  organization_id: ORG,
  actor: { type: "webhook_source", id: "teste" },
  requestId: "req",
  ...extra,
});
const texto = { conversation_id: CONV, type: "text", body: "voltamos às 8h" } as SendMessageInput;

describe("o que o envio escreve na conversa", () => {
  it("a mensagem automática entra na prévia e não toca na espera", async () => {
    const { supabase, capturas } = duble();
    await sendMessageHandler(supabase, ctx({ naoCobreAEspera: true }), texto);
    const patch = capturas.patches.conversations!.at(-1)!;
    expect(patch.last_message_preview).toBe("voltamos às 8h");
    expect(patch).not.toHaveProperty("awaiting_since");
    expect(patch).not.toHaveProperty("unread_count_for_assignee");
    expect(patch).not.toHaveProperty("last_outbound_at");
  });

  it("o controle: sem o ajuste, o envio continua sendo uma resposta", async () => {
    const { supabase, capturas } = duble();
    await sendMessageHandler(supabase, ctx({}), texto);
    const patch = capturas.patches.conversations!.at(-1)!;
    expect(patch.awaiting_since).toBe(ENTRADA);
    expect(patch.unread_count_for_assignee).toBe(0);
    expect(patch.last_outbound_at).toEqual(expect.any(String));
  });
});
