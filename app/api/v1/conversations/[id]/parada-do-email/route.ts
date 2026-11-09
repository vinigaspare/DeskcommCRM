/**
 * GET    /api/v1/conversations/[id]/parada-do-email — o e-mail desta conversa está parado?
 * DELETE /api/v1/conversations/[id]/parada-do-email — reabre o e-mail da conversa (gerente ou admin).
 *
 * O remetente cujo domínio não passou na verificação do servidor que recebeu o
 * e-mail pode pedir para parar, e o pedido dele para só o e-mail desta conversa
 * (migration 9952, `lib/channels/email/parada.ts`): o envio recusa responder. A
 * Inbox mostra a parada nesta conversa, e quem gerencia a reabre aqui. A ficha
 * não foi bloqueada, então não há o que desbloquear nela. Mesmo desenho da
 * `parada-do-site`.
 *
 * A conversa é conferida primeiro pelo client da sessão, que aplica a RLS de quem
 * pede; só então o admin client lê ou limpa a parada, sempre filtrado pela
 * organização da sessão.
 */
import { randomUUID } from "node:crypto";
import type { NextRequest } from "next/server";
import { z } from "zod";

import { fail, ok } from "@/lib/api/wrappers";
import { audit } from "@/lib/audit";
import { requireRole } from "@/lib/auth/require-role";
import { traduzir } from "@/lib/i18n/dicionario";
import { requireSupportWrite } from "@/lib/impersonate/support";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string }> };

const idSchema = z.uuid();

/** A conversa visível para quem pede (RLS da sessão), na organização dela. */
async function conversaVisivel(orgId: string, id: string): Promise<"sim" | "nao" | "erro"> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("conversations")
    .select("id")
    .eq("organization_id", orgId)
    .eq("id", id)
    .maybeSingle();
  if (error) return "erro";
  return data ? "sim" : "nao";
}

export async function GET(_req: NextRequest, ctx: Context): Promise<Response> {
  const requestId = randomUUID();
  const { id } = await ctx.params;
  const authz = await requireRole("viewer", { requestId, resource: "conversations" });
  if (!authz.ok) return authz.response;
  const t = (texto: string) => traduzir(texto, authz.user.idioma);
  if (!idSchema.safeParse(id).success) {
    return fail("validation_failed", t("Conversa inválida."), 422, { requestId });
  }

  const visivel = await conversaVisivel(authz.org.orgId, id);
  if (visivel === "erro") return fail("internal_error", t("Não foi possível carregar a conversa."), 500, { requestId });
  if (visivel === "nao") return fail("not_found", t("Conversa não encontrada."), 404, { requestId });

  const { data, error } = await createAdminClient()
    .from("conversations")
    .select("email_parado_em")
    .eq("organization_id", authz.org.orgId)
    .eq("id", id)
    .maybeSingle();
  if (error) return fail("internal_error", t("Não foi possível carregar a conversa."), 500, { requestId });
  const paradoEm = (data as { email_parado_em: string | null } | null)?.email_parado_em ?? null;
  return ok({ parado_em: paradoEm }, { requestId });
}

export async function DELETE(_req: NextRequest, ctx: Context): Promise<Response> {
  const supportDenied = await requireSupportWrite();
  if (supportDenied) return supportDenied;

  const requestId = randomUUID();
  const { id } = await ctx.params;
  // Reabrir é desfazer o pedido de uma pessoa: decisão de quem gerencia, como o
  // desbloqueio da ficha é de quem administra.
  const authz = await requireRole("manager", { requestId, resource: "conversations" });
  if (!authz.ok) return authz.response;
  const t = (texto: string) => traduzir(texto, authz.user.idioma);
  if (!idSchema.safeParse(id).success) {
    return fail("validation_failed", t("Conversa inválida."), 422, { requestId });
  }

  const visivel = await conversaVisivel(authz.org.orgId, id);
  if (visivel === "erro") return fail("internal_error", t("Não foi possível reabrir o e-mail."), 500, { requestId });
  if (visivel === "nao") return fail("not_found", t("Conversa não encontrada."), 404, { requestId });

  const { data, error } = await createAdminClient()
    .from("conversations")
    .update({ email_parado_em: null })
    .eq("organization_id", authz.org.orgId)
    .eq("id", id)
    .not("email_parado_em", "is", null)
    .select("id");
  if (error) return fail("internal_error", t("Não foi possível reabrir o e-mail."), 500, { requestId });
  if ((data ?? []).length === 0) {
    return fail("not_found", t("O e-mail desta conversa não está parado."), 404, { requestId });
  }

  // O pedido de parar continua no log (`email_channel.sender_stopped`); esta
  // linha diz quem decidiu reabrir.
  await audit({
    action: "email_channel.sender_unstopped",
    actorUserId: authz.user.id,
    organizationId: authz.org.orgId,
    resourceType: "conversation",
    resourceId: id,
    requestId,
    metadata: { origem: "inbox" },
  });

  return ok({ parado_em: null }, { requestId });
}
