import { requireSupportWrite } from "@/lib/impersonate/support";
/**
 * POST /api/v1/ai/knowledge/revisao/[id]
 *
 * Aprova ou descarta UM trecho de conversa pendente (migration 9974).
 *
 *  - `aprovar`: o trecho passa a valer para a busca da IA.
 *  - `descartar`: o trecho sai do acervo, e o hash dele fica guardado na
 *    conversa de origem para a ingestão seguinte não o gravar de novo.
 *
 * Quem decide é `fn_acervo_decidir_trecho`, numa transação, e só sobre trecho
 * PENDENTE da organização da sessão: trecho de outra empresa, já decidido ou
 * inexistente dá a mesma resposta (404), sem confirmar nada sobre ele.
 *
 * Auth: sessão por cookie, papel >= manager. O org vem da sessão, nunca do
 * corpo. Audit: `rag.trecho_aprovado` / `rag.trecho_descartado`.
 */
import { randomUUID } from "node:crypto";
import type { NextRequest } from "next/server";
import { z } from "zod";

import { ok, fail } from "@/lib/api/wrappers";
import { ApiError } from "@/lib/api/types";
import { audit } from "@/lib/audit";
import { requireRole } from "@/lib/auth/require-role";
import { DECISOES_DA_REVISAO } from "@/lib/ai/rag/revisao";
import { traduzir } from "@/lib/i18n/dicionario";
import { validateRequest } from "@/lib/schemas/_validate";
import { createAdminClient } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";

const bodySchema = z.object({ decisao: z.enum(DECISOES_DA_REVISAO) });
const idSchema = z.uuid();

interface RouteCtx {
  params: Promise<{ id: string }>;
}

export async function POST(req: NextRequest, ctx: RouteCtx): Promise<Response> {
  const supportDenied = await requireSupportWrite();
  if (supportDenied) return supportDenied;

  const requestId = randomUUID();
  const { id } = await ctx.params;

  const authz = await requireRole("manager", { requestId, resource: "ai_knowledge" });
  if (!authz.ok) return authz.response;
  const t = (texto: string) => traduzir(texto, authz.user.idioma);

  if (!idSchema.safeParse(id).success) {
    return fail("not_found", t("Trecho não encontrado na fila de revisão."), 404, { requestId });
  }

  let input;
  try {
    input = await validateRequest(bodySchema, req);
  } catch (err) {
    if (err instanceof ApiError) {
      return fail(err.code, err.message, err.status, {
        details: err.details as Record<string, unknown> | undefined,
        requestId,
      });
    }
    throw err;
  }

  const { data, error } = await createAdminClient().rpc("fn_acervo_decidir_trecho", {
    p_org: authz.org.orgId,
    p_chunk: id,
    p_decisao: input.decisao,
  });

  if (error) {
    console.error("[conhecimento-revisao] decisão falhou:", error.message);
    return fail("internal_error", "Erro ao registrar a decisão.", 500, { requestId });
  }
  const decidido = data as {
    decisao: string;
    conversation_id: string | null;
    knowledge_source_id: string | null;
  } | null;
  if (!decidido) {
    return fail("not_found", t("Trecho não encontrado na fila de revisão."), 404, { requestId });
  }

  await audit({
    action: input.decisao === "aprovar" ? "rag.trecho_aprovado" : "rag.trecho_descartado",
    actorUserId: authz.user.id,
    organizationId: authz.org.orgId,
    resourceType: "ai_chunk",
    resourceId: id,
    metadata: {
      chunk_id: id,
      decisao: input.decisao,
      conversation_id: decidido.conversation_id,
      knowledge_source_id: decidido.knowledge_source_id,
    },
    requestId,
  });

  return ok({ id, decisao: input.decisao }, { requestId });
}
