/**
 * O vigia da "primeira resposta" (Nautilus 5.4).
 *
 * `message.sent` é evento de REGISTRO: nasce concluído e nenhum consumidor o
 * vê (`fn_event_log_e_registro`). Tirá-lo de lá mandaria toda mensagem enviada
 * de toda empresa para a fila, por causa de uma regra que quase ninguém liga.
 * Então quem procura é esta rodada (`cron/conversoes-primeira-resposta`, de 15
 * em 15 minutos), só nas empresas com a regra ligada: a mensagem mais antiga
 * da empresa em cada conversa, na janela, vira o pedido
 * `ad_event_rule.first_reply`. Quem decide se ela é mesmo a primeira desde que o
 * negócio nasceu é o consumidor de regras (`regras.handler.ts`), e o livro de
 * envios garante uma vez por negócio, mesmo com a janela se sobrepondo.
 */
import type { SupabaseClient } from "@supabase/supabase-js";

import { logger } from "@/lib/logger";

import { EVENTO_DA_PRIMEIRA_RESPOSTA } from "./regras-de-evento";

/** A janela olha o dobro do intervalo da rodada: uma rodada perdida não perde resposta. */
const JANELA_MS = 30 * 60 * 1000;

export async function rodarPrimeiraResposta(
  admin: SupabaseClient,
  agora: Date = new Date(),
): Promise<{ empresas: number; pedidos: number }> {
  const { data: regras, error } = await admin
    .from("ad_event_rules")
    .select("organization_id")
    .eq("trigger", "primeira_resposta")
    .eq("enabled", true);
  if (error) throw new Error("Não foi possível ler as regras de primeira resposta.");
  const empresas = [...new Set((regras ?? []).map((r) => (r as { organization_id: string }).organization_id))];
  let pedidos = 0;
  const desde = new Date(agora.getTime() - JANELA_MS).toISOString();
  for (const org of empresas) {
    const { data, error: erro } = await admin
      .from("messages")
      .select("id, conversation_id, created_at")
      .eq("organization_id", org)
      .eq("direction", "outbound")
      .neq("type", "reaction")
      .gte("created_at", desde)
      .order("created_at", { ascending: true })
      .limit(500);
    if (erro) {
      logger.warn("[conversoes.primeira-resposta] empresa não lida nesta rodada", { organizationId: org });
      continue;
    }
    const primeiraDaConversa = new Map<string, string>();
    for (const m of (data ?? []) as Array<{ id: string; conversation_id: string | null }>)
      if (m.conversation_id && !primeiraDaConversa.has(m.conversation_id))
        primeiraDaConversa.set(m.conversation_id, m.id);
    for (const [conversa, mensagem] of primeiraDaConversa) {
      const { error: erroEmit } = await admin.rpc("emit_event", {
        p_event_type: EVENTO_DA_PRIMEIRA_RESPOSTA,
        p_entity_kind: "message",
        p_entity_id: mensagem,
        p_payload: { conversation_id: conversa, message_id: mensagem },
        p_metadata: {},
        p_organization_id: org,
      });
      if (!erroEmit) pedidos += 1;
    }
  }
  return { empresas: empresas.length, pedidos };
}
