/**
 * NAUTILUS (6.3 do pós-virada): os dois consumidores do `event_log` da
 * recuperação de lead. `lead.lost` abre a agenda (quando a empresa ligou a
 * recuperação); `message.received` fecha a agenda como respondida, devolve o
 * negócio ao funil e põe a conversa no rodízio. Ver `rodada.ts`.
 */
import type { EventHandler, HandlerResult } from "@/lib/event-log/dispatcher";
import { createAdminClient } from "@/lib/supabase/admin";

import { abrirRecuperacao, respostaDaRecuperacao } from "./rodada";

export const RECUPERACAO_AO_PERDER_KEY = "recuperacao-ao-perder.v1";
export const RECUPERACAO_RESPOSTA_KEY = "recuperacao-resposta.v1";

export const recuperacaoAoPerderHandler: EventHandler = {
  key: RECUPERACAO_AO_PERDER_KEY,
  // Só abre a agenda no banco; quem toca é o cron, que pula empresa parada.
  naOrgParada: "roda",
  events: ["lead.lost"],
  async handle(row): Promise<HandlerResult> {
    const leadId = typeof row.payload.lead_id === "string" ? row.payload.lead_id : null;
    if (!leadId) return { consumer_key: RECUPERACAO_AO_PERDER_KEY, status: "skipped", detail: "evento sem lead_id" };
    const r = await abrirRecuperacao(createAdminClient(), {
      organizationId: row.organization_id,
      leadId,
      agora: new Date(row.created_at ?? Date.now()),
    });
    return { consumer_key: RECUPERACAO_AO_PERDER_KEY, status: r === "aberta" ? "ok" : "skipped", detail: r };
  },
};

export const recuperacaoRespostaHandler: EventHandler = {
  key: RECUPERACAO_RESPOSTA_KEY,
  naOrgParada: "roda",
  events: ["message.received"],
  async handle(row): Promise<HandlerResult> {
    const contactId = typeof row.payload.contact_id === "string" ? row.payload.contact_id : null;
    if (!contactId) return { consumer_key: RECUPERACAO_RESPOSTA_KEY, status: "skipped", detail: "evento sem contact_id" };
    const conversationId = typeof row.payload.conversation_id === "string" ? row.payload.conversation_id : null;
    const havia = await respostaDaRecuperacao(createAdminClient(), {
      organizationId: row.organization_id,
      contactId,
      conversationId,
      agora: new Date(),
    });
    return { consumer_key: RECUPERACAO_RESPOSTA_KEY, status: havia ? "ok" : "skipped", detail: `havia_recuperacao=${havia}` };
  },
};
