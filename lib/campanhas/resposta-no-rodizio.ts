/**
 * A resposta de campanha entra no RODÍZIO — e só a resposta.
 *
 * ═══ O defeito que isto conserta ═══
 *
 * O envio da campanha abre a conversa com `fn_service_begin`: ela nasce `open`
 * e sem dono, e o gatilho `trg_conversation_routing_requested` pede o rodízio
 * NA HORA DO ENVIO. Numa empresa em `round_robin`, cada destinatário virava uma
 * conversa entregue a um atendente antes de responder qualquer coisa — numa
 * lista de 9.000, 9.000 conversas mudas dividindo a capacidade da equipe, e a
 * resposta de verdade ia para quem já estava cheio de conversa que nunca falou.
 * Em `manual`, a resposta ficava na fila sem dono, num lugar só.
 *
 * Pedido do Ivanio e do Renan (Bloco 6, passo 6.2 do plano do pós-virada):
 * quem RESPONDE cai no rodízio da equipe do número, cada resposta numa pessoa,
 * e a conversa fica com quem recebeu.
 *
 * ═══ As duas metades ═══
 *
 * 1. O worker do rodízio (`lib/routing/worker.ts`) não distribui a conversa que
 *    só tem a mensagem da campanha: `conversaAguardaRespostaDaCampanha` diz
 *    que ainda não há ninguém do outro lado, e o evento fecha sem dono.
 * 2. Quando a pessoa responde, `pedirRodizioParaARespostaDaCampanha` (chamada
 *    pelo consumidor de `message.received` da campanha) pede o rodízio de novo
 *    pela MESMA função do banco que a devolução e o handoff já usam
 *    (`fn_request_channel_routing`). A partir dali é o rodízio de sempre: os
 *    responsáveis do número, a disponibilidade, a capacidade e a vez.
 *
 * ═══ Ficar com quem recebeu ═══
 *
 * Nada aqui solta dono. Quem recebeu a resposta continua dono da conversa nas
 * mensagens seguintes, e uma campanha nova para a mesma pessoa reabre a
 * conversa com o mesmo dono (`fn_service_begin` não mexe em `assigned_to`).
 * O único caminho que solta é a conversa ENCERRADA que recebe mensagem nova —
 * e esse é o ajuste "A conversa fica com quem atendeu" das configurações de
 * atendimento, que a empresa liga quando quer a mesma pessoa até o fim.
 */
import type { SupabaseClient } from "@supabase/supabase-js";

import { janelaDeAtribuicaoMs, lerConfiguracao } from "./configuracao";

/** Estados em que a mensagem da campanha saiu (ou está saindo) e ninguém respondeu. */
const AGUARDANDO = new Set(["sending", "sent", "delivered", "read"]);

export interface EnvioDaCampanha {
  status: string;
  sending_at: string | null;
  sent_at: string | null;
}

/**
 * A conversa só tem, do lado do contato, silêncio desde a campanha — puro.
 *
 * `true` quando existe um envio da campanha em andamento ou entregue, e o
 * contato não escreveu nada DEPOIS dele. A hora do envio é `sent_at` e, enquanto
 * ele não existe, `sending_at`: o rodízio pode olhar a conversa no meio do envio,
 * porque o gatilho dispara dentro de `fn_service_begin`, antes de a mensagem sair.
 */
export function conversaAguardaRespostaDaCampanha(
  envios: readonly EnvioDaCampanha[],
  ultimaEntradaEm: string | null,
): boolean {
  const entrada = ultimaEntradaEm ? new Date(ultimaEntradaEm).getTime() : null;
  return envios.some((e) => {
    if (!AGUARDANDO.has(e.status)) return false;
    const quando = e.sent_at ?? e.sending_at;
    if (!quando) return false;
    const t = new Date(quando).getTime();
    if (Number.isNaN(t)) return false;
    return entrada === null || Number.isNaN(entrada) || entrada < t;
  });
}

/**
 * Lê os envios recentes da campanha para este contato e aplica a regra.
 *
 * Por CONTATO, não por conversa: `campaign_recipients.conversation_id` só é
 * gravado depois de `fn_service_begin`, e o evento do rodízio nasce dentro dele.
 * Só entra o que saiu dentro da janela de atribuição da organização: depois
 * dela, a mensagem da campanha deixa de ser "a campanha que falou com ele".
 *
 * Falha de leitura devolve `false` — o rodízio segue como sempre. Errar para o
 * lado de distribuir uma conversa muda é o comportamento de antes; errar para o
 * lado de não distribuir deixaria uma resposta sem dono.
 */
export async function aguardaRespostaDaCampanha(
  admin: Pick<SupabaseClient, "from">,
  entrada: {
    organizationId: string;
    contactId: string | null;
    ultimaEntradaEm: string | null;
    settings: unknown;
    agora: Date;
  },
): Promise<boolean> {
  if (!entrada.contactId) return false;
  const janelaMs = janelaDeAtribuicaoMs(lerConfiguracao(entrada.settings));
  const piso = new Date(entrada.agora.getTime() - janelaMs).toISOString();
  const { data, error } = await admin
    .from("campaign_recipients")
    .select("status, sending_at, sent_at")
    .eq("organization_id", entrada.organizationId)
    .eq("contact_id", entrada.contactId)
    .in("status", [...AGUARDANDO])
    .or(`sent_at.gte.${piso},sending_at.gte.${piso}`)
    .order("sending_at", { ascending: false, nullsFirst: false })
    .limit(5);
  if (error || !data) return false;
  return conversaAguardaRespostaDaCampanha(data as EnvioDaCampanha[], entrada.ultimaEntradaEm);
}

/**
 * A resposta chegou: se a conversa é de campanha, pede o rodízio.
 *
 * O pedido é a função do banco, que não faz nada quando a conversa já tem dono
 * ou não está aberta — por isso chamar de novo a cada mensagem é seguro, e a
 * conversa que já caiu com alguém fica com ele.
 *
 * Devolve `true` quando houve pedido. Lança em erro do banco: quem chama é o
 * consumidor do `event_log`, e o backoff dele é a nova tentativa.
 */
export async function pedirRodizioParaARespostaDaCampanha(
  admin: Pick<SupabaseClient, "from" | "rpc">,
  entrada: { organizationId: string; conversationId: string | null },
): Promise<boolean> {
  if (!entrada.conversationId) return false;
  const { data, error } = await admin
    .from("campaign_recipients")
    .select("id")
    .eq("organization_id", entrada.organizationId)
    .eq("conversation_id", entrada.conversationId)
    .limit(1);
  if (error) throw new Error(`resposta de campanha: leitura do destinatário — ${error.message}`);
  if (!data || data.length === 0) return false;
  const { error: erroDoPedido } = await admin.rpc("fn_request_channel_routing", {
    p_org: entrada.organizationId,
    p_conversation: entrada.conversationId,
  });
  if (erroDoPedido) throw new Error(`resposta de campanha: pedido de rodízio — ${erroDoPedido.message}`);
  return true;
}
