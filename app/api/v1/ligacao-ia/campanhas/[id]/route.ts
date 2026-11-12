/**
 * NAUTILUS (6.6, parte 2): uma campanha de ligação da IA.
 *
 * - `GET`: a campanha, o relatório da rodada e os contatos com o resultado e a
 *   última ligação de cada um (para abrir a conversa na íntegra em Chamadas).
 * - `PATCH { acao: "iniciar" | "pausar" }`.
 */
import { randomUUID } from "node:crypto";
import { type NextRequest } from "next/server";
import { z } from "zod";

import { ok, fail } from "@/lib/api/wrappers";
import { requireRole } from "@/lib/auth/require-role";
import { requireSupportWrite } from "@/lib/impersonate/support";
import { createAdminClient } from "@/lib/supabase/admin";
import { mudarSituacao, relatorioDaCampanha } from "@/lib/voice/campanhas/campanha";

export const dynamic = "force-dynamic";

const idSchema = z.string().uuid();
const patchSchema = z.object({ acao: z.enum(["iniciar", "pausar"]) });

export async function GET(_req: NextRequest, ctx: { params: Promise<{ id: string }> }): Promise<Response> {
  const requestId = randomUUID();
  const authz = await requireRole("manager", { requestId, resource: "voice_call_campaigns" });
  if (!authz.ok) return authz.response;
  const id = idSchema.safeParse((await ctx.params).id);
  if (!id.success) return fail("not_found", "Campanha não encontrada.", 404, { requestId });

  const admin = createAdminClient();
  const orgId = authz.org.orgId;
  const { data: campanha } = await admin
    .from("voice_call_campaigns")
    .select("id, nome, motivo, situacao, publico, simultaneas, tentativas_max, intervalo_minutos, criada_em, iniciada_em, concluida_em")
    .eq("organization_id", orgId)
    .eq("id", id.data)
    .maybeSingle();
  if (!campanha) return fail("not_found", "Campanha não encontrada.", 404, { requestId });

  const [relatorio, { data: contatos }] = await Promise.all([
    relatorioDaCampanha(admin, orgId, id.data),
    admin
      .from("voice_call_campaign_contacts")
      .select("id, lead_id, contact_id, situacao, tentativas, resultado, motivo_da_recusa, ultima_ligacao_id, atualizada_em, contacts(name, display_name, phone_number), crm_leads(title)")
      .eq("organization_id", orgId)
      .eq("campanha_id", id.data)
      .order("atualizada_em", { ascending: false })
      .limit(200),
  ]);
  return ok({ campanha, relatorio, contatos: contatos ?? [] }, { requestId });
}

export async function PATCH(req: NextRequest, ctx: { params: Promise<{ id: string }> }): Promise<Response> {
  const acompanhamentoNegado = await requireSupportWrite();
  if (acompanhamentoNegado) return acompanhamentoNegado;

  const requestId = randomUUID();
  const authz = await requireRole("manager", { requestId, resource: "voice_call_campaigns" });
  if (!authz.ok) return authz.response;
  const id = idSchema.safeParse((await ctx.params).id);
  if (!id.success) return fail("not_found", "Campanha não encontrada.", 404, { requestId });

  let corpo: unknown;
  try {
    corpo = await req.json();
  } catch {
    return fail("invalid_request", "Body JSON inválido.", 400, { requestId });
  }
  const parsed = patchSchema.safeParse(corpo);
  if (!parsed.success) return fail("validation_failed", "Ação inválida.", 422, { requestId });

  const mudou = await mudarSituacao(createAdminClient(), {
    orgId: authz.org.orgId,
    userId: authz.user.id,
    id: id.data,
    para: parsed.data.acao === "iniciar" ? "rodando" : "pausada",
    agora: new Date(),
  });
  if (!mudou) return fail("conflict", "A campanha não está numa situação que permita isso.", 409, { requestId });
  return ok({ id: id.data }, { requestId });
}
