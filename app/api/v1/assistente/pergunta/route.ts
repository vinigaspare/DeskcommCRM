import { randomUUID } from "node:crypto";
import { type NextRequest } from "next/server";

import { LlmBudgetExceededError, LlmNotConfiguredError } from "@/lib/agent-engine/edge/llm/run-model-call";
import { fail, ok } from "@/lib/api/wrappers";
import { requireRole } from "@/lib/auth/require-role";
import { traduzir } from "@/lib/i18n/dicionario";
import { requireSupportWrite } from "@/lib/impersonate/support";
import { logger } from "@/lib/logger";
import { montarContextoDaPergunta, pedidoSchema, responderPergunta, semMarkdown } from "@/lib/nautilus/pergunta";
import { createClient } from "@/lib/supabase/server";
import { fusoUtilizavel } from "@/lib/tempo/fusos";

export const dynamic = "force-dynamic";

/**
 * NAUTILUS: POST /api/v1/assistente/pergunta — a barra "Peça ou procure".
 * Lê o CRM com a RLS de quem pergunta e pede a resposta à IA da empresa, sem
 * ferramenta nenhuma (só leitura). Ver `lib/nautilus/pergunta.ts`.
 */
export async function POST(req: NextRequest): Promise<Response> {
  const denied = await requireSupportWrite();
  if (denied) return denied;
  const requestId = randomUUID();
  const authz = await requireRole("agent", { requestId, resource: "assistente" });
  if (!authz.ok) return authz.response;
  const t = (texto: string) => traduzir(texto, authz.user.idioma);

  const corpo = pedidoSchema.safeParse(await req.json().catch(() => null));
  if (!corpo.success) {
    return fail("validation_failed", t("Escreva a pergunta com 2 a 500 caracteres."), 422, { requestId });
  }

  const supabase = await createClient();
  const contexto = await montarContextoDaPergunta(supabase, {
    orgId: authz.org.orgId,
    userId: authz.user.id,
    fuso: fusoUtilizavel(authz.org.timezone),
    agora: new Date(),
  });

  try {
    const { texto } = await responderPergunta(corpo.data.pergunta, contexto, {
      orgId: authz.org.orgId,
      idioma: authz.user.idioma,
    });
    if (!texto) return fail("ai_empty", t("A IA não devolveu resposta. Tente perguntar de outro jeito."), 502, { requestId });
    return ok({ resposta: semMarkdown(texto) }, { requestId });
  } catch (err) {
    if (err instanceof LlmBudgetExceededError) {
      return fail("ai_budget_exceeded", t("O orçamento de IA do mês acabou. Ajuste em IA > Uso e orçamento."), 402, { requestId });
    }
    if (err instanceof LlmNotConfiguredError) {
      return fail("ai_not_configured", t("A IA desta empresa ainda não está configurada."), 409, { requestId });
    }
    logger.error("[assistente] pergunta falhou", {
      organization_id: authz.org.orgId,
      error: err instanceof Error ? err.message : String(err),
      requestId,
    });
    return fail("ai_failed", t("Não consegui falar com a IA agora. Tente de novo em instantes."), 502, { requestId });
  }
}
