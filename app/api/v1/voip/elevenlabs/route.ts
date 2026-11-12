/**
 * NAUTILUS (6.6, parte 1): a ligação da IA pela ElevenLabs, na tela do tronco.
 *
 * - `PUT { chave }`: confere a chave na ElevenLabs e grava cifrada na linha do
 *   tronco. O tronco (o ramal) precisa estar salvo antes.
 * - `POST`: liga a integração: cadastra o ramal como tronco de saída na conta da
 *   ElevenLabs da empresa e cria ou atualiza o agente a partir do agente de voz
 *   ativo. Pode ser chamado de novo para levar à ElevenLabs um prompt mudado.
 *
 * Só admin. A chave nunca volta: a tela vê os quatro últimos dígitos pela view
 * segura (`GET /api/v1/voip/trunk`).
 */
import { randomUUID } from "node:crypto";
import { type NextRequest } from "next/server";
import { z } from "zod";

import { ok, fail } from "@/lib/api/wrappers";
import { requireRole } from "@/lib/auth/require-role";
import { requireSupportWrite } from "@/lib/impersonate/support";
import { createAdminClient } from "@/lib/supabase/admin";
import { guardarChaveDaElevenLabs, ligarElevenLabs } from "@/lib/voice/elevenlabs/config";

export const dynamic = "force-dynamic";

const putSchema = z.object({ chave: z.string().trim().min(20).max(200) });

export async function PUT(req: NextRequest): Promise<Response> {
  const acompanhamentoNegado = await requireSupportWrite();
  if (acompanhamentoNegado) return acompanhamentoNegado;

  const requestId = randomUUID();
  const authz = await requireRole("admin", { requestId, resource: "voip_trunk_settings" });
  if (!authz.ok) return authz.response;

  let corpo: unknown;
  try {
    corpo = await req.json();
  } catch {
    return fail("invalid_request", "Body JSON inválido.", 400, { requestId });
  }
  const parsed = putSchema.safeParse(corpo);
  if (!parsed.success) return fail("validation_failed", "Chave inválida.", 422, { requestId });

  const r = await guardarChaveDaElevenLabs({
    admin: createAdminClient(),
    orgId: authz.org.orgId,
    userId: authz.user.id,
    chave: parsed.data.chave,
  });
  if (!r.ok) {
    if (r.motivo === "sem_tronco") return fail("trunk_required", "Salve o ramal (o tronco) antes da chave.", 422, { requestId });
    if (r.motivo === "chave_recusada") return fail("key_rejected", "A ElevenLabs recusou essa chave.", 422, { requestId });
    if (r.motivo === "elevenlabs") return fail("provider_unavailable", "Não foi possível falar com a ElevenLabs agora.", 502, { requestId });
    return fail("internal_error", "Erro ao salvar a chave.", 500, { requestId });
  }
  return ok({ last4: r.last4 }, { requestId });
}

export async function POST(): Promise<Response> {
  const acompanhamentoNegado = await requireSupportWrite();
  if (acompanhamentoNegado) return acompanhamentoNegado;

  const requestId = randomUUID();
  const authz = await requireRole("admin", { requestId, resource: "voip_trunk_settings" });
  if (!authz.ok) return authz.response;

  const r = await ligarElevenLabs({ admin: createAdminClient(), orgId: authz.org.orgId, userId: authz.user.id });
  if (!r.ok) {
    if (r.motivo === "sem_config") return fail("not_configured", "Salve o ramal e a chave da ElevenLabs antes.", 422, { requestId });
    if (r.motivo === "sem_agente_de_voz") return fail("voice_agent_required", "Ative um agente de voz antes.", 422, { requestId });
    if (r.motivo === "elevenlabs") return fail("provider_unavailable", "A ElevenLabs recusou o pedido.", 502, { requestId, details: r.detalhe });
    return fail("internal_error", "Erro ao ligar a ElevenLabs.", 500, { requestId });
  }
  return ok({ agente_id: r.agenteId, numero_id: r.numeroId }, { requestId });
}
