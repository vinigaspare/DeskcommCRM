/**
 * PATCH /api/v1/calls/[id]/resultado — quem ligou pelo CRM marca como foi.
 *
 * Fase 2 do plano de paridade com a 3C. O resultado e a anotação ficam na própria
 * ligação (`metadata.ligacao_humana`) e aparecem na ficha e em Chamadas. Marca
 * quem fez a ligação; gerente para cima marca a de qualquer pessoa.
 */
import { randomUUID } from "node:crypto";

import type { NextRequest } from "next/server";
import { z } from "zod";

import { fail, ok } from "@/lib/api/wrappers";
import { requireRole } from "@/lib/auth/require-role";
import { roleAtLeast } from "@/lib/auth/types";
import { traduzir } from "@/lib/i18n/dicionario";
import { requireSupportWrite } from "@/lib/impersonate/support";
import { createAdminClient } from "@/lib/supabase/admin";
import { registrarResultado, RESULTADOS_DA_PESSOA } from "@/lib/voice/api4com/ligacao-humana";

export const dynamic = "force-dynamic";

const corpoSchema = z.object({
  resultado: z.enum(RESULTADOS_DA_PESSOA),
  anotacao: z.string().trim().max(1000).optional(),
});

const MENSAGEM = {
  nao_encontrada: "Ligação não encontrada.",
  nao_e_sua: "Só quem fez a ligação marca o resultado.",
  aberta: "A ligação ainda não terminou.",
} as const;

export async function PATCH(req: NextRequest, ctx: { params: Promise<{ id: string }> }): Promise<Response> {
  const negado = await requireSupportWrite();
  if (negado) return negado;
  const requestId = randomUUID();
  const authz = await requireRole("agent", { requestId, resource: "voice_calls" });
  if (!authz.ok) return authz.response;
  const t = (texto: string) => traduzir(texto, authz.user.idioma);
  const { id } = await ctx.params;
  if (!z.string().uuid().safeParse(id).success) return fail("validation_failed", t("Ligação não encontrada."), 422, { requestId });
  const parsed = corpoSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return fail("validation_failed", t("Dados inválidos."), 422, { requestId });

  const r = await registrarResultado({
    admin: createAdminClient(),
    orgId: authz.org.orgId,
    userId: authz.user.id,
    podeDeOutros: roleAtLeast(authz.org.role, "manager"),
    ligacaoId: id,
    resultado: parsed.data.resultado,
    anotacao: parsed.data.anotacao || null,
  });
  if (!r.ok) {
    const status = r.motivo === "nao_encontrada" ? 404 : r.motivo === "nao_e_sua" ? 403 : 409;
    return fail(r.motivo === "nao_encontrada" ? "not_found" : "forbidden", t(MENSAGEM[r.motivo]), status, { requestId });
  }
  return ok({ registrado: true }, { requestId });
}
