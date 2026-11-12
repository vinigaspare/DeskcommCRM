/**
 * NAUTILUS (6.6, parte 2): campanhas de ligação da IA.
 *
 * - `GET`: as campanhas da empresa, com o tamanho e a situação de cada uma.
 * - `POST`: cria uma campanha em rascunho, com o público tirado na hora.
 *
 * Gerente para cima, como o horário de ligação da IA. As tabelas são só de
 * servidor: a rota filtra a organização ativa.
 */
import { randomUUID } from "node:crypto";
import { type NextRequest } from "next/server";

import { ok, fail } from "@/lib/api/wrappers";
import { requireRole } from "@/lib/auth/require-role";
import { requireSupportWrite } from "@/lib/impersonate/support";
import { createAdminClient } from "@/lib/supabase/admin";
import { criarCampanha, novaCampanhaSchema } from "@/lib/voice/campanhas/campanha";

export const dynamic = "force-dynamic";

export async function GET(): Promise<Response> {
  const requestId = randomUUID();
  const authz = await requireRole("manager", { requestId, resource: "voice_call_campaigns" });
  if (!authz.ok) return authz.response;
  const admin = createAdminClient();
  const { data, error } = await admin
    .from("voice_call_campaigns")
    .select("id, nome, motivo, situacao, simultaneas, tentativas_max, intervalo_minutos, criada_em, iniciada_em, concluida_em")
    .eq("organization_id", authz.org.orgId)
    .order("criada_em", { ascending: false })
    .limit(100);
  if (error) return fail("internal_error", "Erro ao ler as campanhas.", 500, { requestId });
  return ok(data ?? [], { requestId });
}

export async function POST(req: NextRequest): Promise<Response> {
  const acompanhamentoNegado = await requireSupportWrite();
  if (acompanhamentoNegado) return acompanhamentoNegado;

  const requestId = randomUUID();
  const authz = await requireRole("manager", { requestId, resource: "voice_call_campaigns" });
  if (!authz.ok) return authz.response;

  let corpo: unknown;
  try {
    corpo = await req.json();
  } catch {
    return fail("invalid_request", "Body JSON inválido.", 400, { requestId });
  }
  const parsed = novaCampanhaSchema.safeParse(corpo);
  if (!parsed.success) {
    return fail("validation_failed", "Campos inválidos.", 422, { requestId, details: parsed.error.flatten() });
  }
  try {
    const r = await criarCampanha(createAdminClient(), {
      orgId: authz.org.orgId,
      userId: authz.user.id,
      dados: parsed.data,
      agora: new Date(),
    });
    return ok(r, { requestId });
  } catch {
    return fail("internal_error", "Erro ao criar a campanha.", 500, { requestId });
  }
}
