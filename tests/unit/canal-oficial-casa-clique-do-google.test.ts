import type { SupabaseClient } from "@supabase/supabase-js";
import { describe, expect, it, vi } from "vitest";

import { ingestMetaInbound } from "@/lib/channels/meta/ingest";
import type { InboundMessageEvent } from "@/lib/channels/meta/webhook";

/**
 * Nautilus, Bloco 5.2 (furo 1 do levantamento de 01/11/2026): a entrada da API
 * oficial não casava o token do clique do Google que vem no texto da mensagem;
 * as entradas por QR e Zernio casavam. O lead da página de captura do Google
 * que chegava pelo número oficial perdia o gclid.
 */
const casar = vi.hoisted(() => vi.fn(async () => {}));

vi.mock("@/lib/plataformas-de-anuncio/google/atribuicao", () => ({
  extrairEEstamparAtribuicaoGoogle: casar,
}));
vi.mock("@/lib/channels/contato-por-telefone", () => ({
  encontrarContatoPorTelefone: async () => null,
}));
vi.mock("@/lib/channels/pos-entrada", () => ({ aplicarEfeitosPosEntrada: async () => {} }));

function adminFalso(): SupabaseClient {
  const from = (table: string) => {
    if (table === "channel_sessions") {
      const chain: Record<string, unknown> = {
        select: () => chain,
        eq: () => chain,
        is: () => chain,
        maybeSingle: async () => ({ data: { id: "session-1", organization_id: "org-1" }, error: null }),
      };
      return chain;
    }
    if (table === "messages") {
      const terminal = { maybeSingle: async () => ({ data: { id: "message-1" }, error: null }) };
      return { insert: () => ({ select: () => terminal }) };
    }
    throw new Error(`tabela inesperada: ${table}`);
  };
  const rpc = async (name: string) => {
    if (name === "fn_upsert_wa_contact") return { data: "contact-1", error: null };
    if (name === "fn_upsert_wa_conversation") return { data: "conversation-1", error: null };
    return { data: null, error: null };
  };
  return { from, rpc } as unknown as SupabaseClient;
}

describe("entrada da API oficial: clique do Google no texto", () => {
  it("casa o token [ref:] com o contato, como as entradas por QR e Zernio", async () => {
    const evento: InboundMessageEvent = {
      kind: "inbound_message",
      wabaId: "waba-1",
      phoneNumberId: "phone-1",
      externalId: "wamid.GOOGLE",
      from: "5519999999999",
      profileName: "Cliente",
      sentAt: new Date("2026-11-01T12:00:00.000Z"),
      type: "text",
      text: "Olá, vim pelo site [ref:K7M2P9]",
      media: null,
      referral: null,
    };
    const r = await ingestMetaInbound(adminFalso(), evento, { organizationId: "org-1" });
    expect(r.status).toBe("ingested");
    expect(casar).toHaveBeenCalledWith(expect.anything(), "org-1", "contact-1", "Olá, vim pelo site [ref:K7M2P9]");
  });
});
