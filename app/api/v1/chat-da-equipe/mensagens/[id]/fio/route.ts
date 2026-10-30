/**
 * GET /api/v1/chat-da-equipe/mensagens/[id]/fio — a mensagem do canal e as
 * respostas no fio dela, da mais antiga para a mais nova.
 *
 * Nautilus. Pedido com o id de uma resposta abre o fio inteiro a que ela
 * pertence. Mensagem de outra empresa, ou de conversa direta de outra dupla,
 * devolve 404.
 */
import { randomUUID } from "node:crypto";
import { type NextRequest } from "next/server";

import { fail, ok } from "@/lib/api/wrappers";
import { requireRole } from "@/lib/auth/require-role";
import type { MensagemDoChat } from "@/lib/chat-da-equipe/regras";
import { COLUNAS_DA_MENSAGEM, canalDaEmpresa } from "@/lib/chat-da-equipe/servidor";
import { traduzir } from "@/lib/i18n/dicionario";
import { createAdminClient } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";

interface RouteParams {
  params: Promise<{ id: string }>;
}

/** Respostas por fio que a tela mostra. Fio maior que isso pede outro canal. */
const TETO_DO_FIO = 500;

export async function GET(_req: NextRequest, { params }: RouteParams): Promise<Response> {
  const requestId = randomUUID();
  const authz = await requireRole("agent", { requestId, resource: "team_chat" });
  if (!authz.ok) return authz.response;
  const { id } = await params;
  const admin = createAdminClient();
  const naoEncontrada = () =>
    fail("not_found", traduzir("Mensagem não encontrada.", authz.user.idioma), 404, { requestId });

  const { data: pedida } = await admin
    .from("team_chat_messages")
    .select(COLUNAS_DA_MENSAGEM)
    .eq("organization_id", authz.org.orgId)
    .eq("id", id)
    .maybeSingle();
  if (!pedida) return naoEncontrada();
  let raiz = pedida as MensagemDoChat;
  if (raiz.resposta_a) {
    const { data } = await admin
      .from("team_chat_messages")
      .select(COLUNAS_DA_MENSAGEM)
      .eq("organization_id", authz.org.orgId)
      .eq("id", raiz.resposta_a)
      .maybeSingle();
    if (!data) return naoEncontrada();
    raiz = data as MensagemDoChat;
  }
  if (!(await canalDaEmpresa(admin, authz.org.orgId, raiz.canal_id, authz.user.id))) return naoEncontrada();

  const { data: respostas, error } = await admin
    .from("team_chat_messages")
    .select(COLUNAS_DA_MENSAGEM)
    .eq("organization_id", authz.org.orgId)
    .eq("resposta_a", raiz.id)
    .order("created_at", { ascending: true })
    .limit(TETO_DO_FIO);
  if (error) return fail("internal_error", "Erro ao abrir o fio.", 500, { requestId });

  return ok(
    {
      mensagem: { ...raiz, mencionados: raiz.mencionados ?? [] },
      respostas: ((respostas ?? []) as MensagemDoChat[]).map((r) => ({ ...r, mencionados: r.mencionados ?? [] })),
    },
    { requestId },
  );
}
