/**
 * GET /api/v1/ai/knowledge/revisao
 *
 * A fila de trechos de conversa esperando a gestão (migration 9974).
 *
 * Devolve o trecho como ele vai ficar no acervo, ou seja, já anonimizado: é
 * esse texto que a IA leria ao atender outros clientes, e é nele que quem
 * revisa enxerga o nome que o anonimizador deixou passar. Do mais antigo para o
 * mais novo, com a contagem total e o teto da fila (quando ela enche, o lote de
 * conversas para de aprender até a revisão andar).
 *
 * Auth: sessão por cookie, papel >= manager (o mesmo do resto do acervo). O org
 * vem da sessão; a leitura usa a chave de serviço e filtra por ele.
 */
import { randomUUID } from "node:crypto";

import { ok, fail } from "@/lib/api/wrappers";
import { requireRole } from "@/lib/auth/require-role";
import { LIMITE_DE_TRECHOS_PENDENTES, listarPendentes } from "@/lib/ai/rag/revisao";
import { createAdminClient } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";

export async function GET(): Promise<Response> {
  const requestId = randomUUID();

  const authz = await requireRole("manager", { requestId, resource: "ai_knowledge" });
  if (!authz.ok) return authz.response;

  try {
    const { trechos, total } = await listarPendentes(createAdminClient(), authz.org.orgId);
    return ok({ trechos, total, limite: LIMITE_DE_TRECHOS_PENDENTES }, { requestId });
  } catch (err) {
    console.error(
      "[conhecimento-revisao] leitura da fila falhou:",
      err instanceof Error ? err.message : String(err),
    );
    return fail("internal_error", "Erro ao ler a fila de revisão.", 500, { requestId });
  }
}
