import { randomUUID } from "node:crypto";
import { type NextRequest } from "next/server";

import { fail, ok } from "@/lib/api/wrappers";
import { requireRole } from "@/lib/auth/require-role";
import { leituraDaConversaPelaOperacao } from "@/lib/contacts/contato-pessoal";
import { traduzir } from "@/lib/i18n/dicionario";
import { logger } from "@/lib/logger";
import { dadosDoCopiloto } from "@/lib/nautilus/copiloto";
import { createClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

interface RouteParams {
  params: Promise<{ id: string }>;
}

/**
 * NAUTILUS: o Copiloto da conversa (lib/nautilus/copiloto.ts). Devolve a
 * anotação mais recente que o agente de IA gravou para esta conversa: o resumo
 * e o próximo passo. Lido com o cliente do usuário, então a RLS de
 * `lead_checkpoints` (segue a visibilidade da conversa) vale além do filtro abaixo.
 */
export async function GET(_req: NextRequest, { params }: RouteParams): Promise<Response> {
  const requestId = randomUUID();
  const authz = await requireRole("agent", { requestId, resource: "lead_checkpoints" });
  if (!authz.ok) return authz.response;
  const t = (texto: string) => traduzir(texto, authz.user.idioma);
  const { org } = authz;
  const { id } = await params;

  const supabase = await createClient();

  const { data: conversa } = await supabase
    .from("conversations")
    .select("id")
    .eq("id", id)
    .eq("organization_id", org.orgId)
    .maybeSingle();
  if (!conversa) return fail("not_found", t("Conversa não encontrada."), 404, { requestId });
  // Contato pessoal sai da operação em todos os papéis (spec 21): o mesmo 404
  // mudo da conversa, também para esta rota irmã.
  const leitura = await leituraDaConversaPelaOperacao(supabase, { organizationId: org.orgId, conversationId: id });
  if (leitura === "erro") return fail("internal_error", t("Não foi possível carregar o Copiloto."), 500, { requestId });
  if (leitura === "pessoal") return fail("not_found", t("Conversa não encontrada."), 404, { requestId });

  const { data, error } = await supabase
    .from("lead_checkpoints")
    .select("rolling_summary, next_action, created_at")
    .eq("conversation_id", id)
    .eq("organization_id", org.orgId)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();

  if (error) {
    logger.error("[copiloto] leitura falhou", {
      conversation_id: id,
      organization_id: org.orgId,
      error: error.message,
      requestId,
    });
    return fail("internal_error", t("Não foi possível carregar o Copiloto."), 500, { requestId });
  }

  return ok(dadosDoCopiloto(data), { requestId });
}
