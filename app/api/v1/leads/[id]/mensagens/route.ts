/**
 * GET /api/v1/leads/[id]/mensagens — as mensagens do negócio, no formato da
 * linha do tempo (Nautilus).
 *
 * Irmã de `leads/[id]/timeline`: aquela conta as atividades, esta traz o que o
 * cliente e a equipe disseram, para o dossiê juntar as duas
 * (`lib/leads/linha-do-tempo-com-mensagens.ts`).
 *
 * O eixo é o CONTATO do negócio, a partir de quando o negócio nasceu: conversa
 * de antes dele é de outro assunto. Negócio sem contato não tem conversa e
 * devolve lista vazia. A leitura é pela sessão (RLS), então quem só enxerga a
 * própria carteira só vê as mensagens que já veria na Inbox.
 */
import { randomUUID } from "node:crypto";
import { type NextRequest } from "next/server";

import { fail, ok } from "@/lib/api/wrappers";
import { requireRole } from "@/lib/auth/require-role";
import { nomeDoContato } from "@/lib/contacts/rotulo-do-contato";
import { traduzir } from "@/lib/i18n/dicionario";
import { comNomeDoAtor } from "@/lib/leads/timeline-query";
import {
  LIMITE_DE_MENSAGENS,
  mensagemComoItem,
  type MensagemDoNegocio,
} from "@/lib/leads/linha-do-tempo-com-mensagens";
import { createClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

/** Folga antes do nascimento do negócio: ele nasce DA primeira mensagem. */
const FOLGA_MS = 10 * 60 * 1000;

interface RouteCtx {
  params: Promise<{ id: string }>;
}

export async function GET(_req: NextRequest, ctx: RouteCtx): Promise<Response> {
  const requestId = randomUUID();
  const authz = await requireRole("viewer", { requestId, resource: "lead_messages" });
  if (!authz.ok) return authz.response;
  const t = (texto: string) => traduzir(texto, authz.user.idioma);
  const { id: leadId } = await ctx.params;

  const supabase = await createClient();
  const { data: lead, error: leadErr } = await supabase
    .from("crm_leads")
    .select("id, contact_id, created_at")
    .eq("organization_id", authz.org.orgId)
    .eq("id", leadId)
    .maybeSingle();
  if (leadErr) return fail("internal_error", leadErr.message, 500, { requestId });
  if (!lead) return fail("not_found", t("Negócio não encontrado."), 404, { requestId });
  const l = lead as { id: string; contact_id: string | null; created_at: string };
  if (!l.contact_id) return ok([], { requestId });

  const desde = new Date(new Date(l.created_at).getTime() - FOLGA_MS).toISOString();
  const [mensagens, contato] = await Promise.all([
    supabase
      .from("messages")
      .select("id, organization_id, contact_id, direction, type, body, sent_at, sent_via, sent_by_user_id")
      .eq("organization_id", authz.org.orgId)
      .eq("contact_id", l.contact_id)
      .gte("sent_at", desde)
      .neq("type", "reaction")
      .order("sent_at", { ascending: false })
      .limit(LIMITE_DE_MENSAGENS),
    supabase
      .from("contacts")
      .select("name, display_name")
      .eq("organization_id", authz.org.orgId)
      .eq("id", l.contact_id)
      .maybeSingle(),
  ]);
  if (mensagens.error) return fail("internal_error", mensagens.error.message, 500, { requestId });

  const nomeDoCliente = nomeDoContato(contato.data as { name?: string | null; display_name?: string | null } | null);
  const itens = ((mensagens.data ?? []) as MensagemDoNegocio[]).map((m) =>
    mensagemComoItem(m, { leadId: l.id, nomeDoContato: nomeDoCliente }),
  );
  // O nome de quem mandou pela equipe sai pelo mesmo resolvedor da linha do
  // tempo; o do cliente, que não é usuário, volta por cima.
  const comNomes = await comNomeDoAtor(supabase, itens);
  return ok(
    comNomes.map((item) =>
      item.actor_kind === "contact" ? { ...item, actor_user_name: nomeDoCliente } : item,
    ),
    { requestId },
  );
}
