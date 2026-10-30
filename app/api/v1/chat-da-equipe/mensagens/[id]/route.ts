import { requireSupportWrite } from "@/lib/impersonate/support";
/**
 * PATCH  /api/v1/chat-da-equipe/mensagens/[id] — o autor troca o texto (`{ corpo }`).
 * DELETE /api/v1/chat-da-equipe/mensagens/[id] — apaga: o autor a sua, gerente e
 *        acima a de qualquer um da empresa.
 *
 * Nautilus. Vale no canal, no fio e na conversa direta. Editar marca
 * `editada_em` e recalcula as menções (só quem pode ver a conversa). Apagar é
 * marcar: corpo, menções e anexos saem, a linha fica e o fio continua; os
 * arquivos saem do bucket. Mensagem de outra empresa, ou de direta de outra
 * dupla, dá 404. A auditoria guarda canal e quem apagou, nunca o texto.
 */
import { randomUUID } from "node:crypto";
import { type NextRequest } from "next/server";

import { audit } from "@/lib/audit";
import { fail, ok } from "@/lib/api/wrappers";
import { requireRole } from "@/lib/auth/require-role";
import { roleAtLeast } from "@/lib/auth/types";
import {
  BUCKET_DOS_ANEXOS,
  anexoPertenceAoCanal,
  edicaoSchema,
  mencionadosDoCorpo,
  mensagemParaTela,
  podeApagar,
  podeEditar,
  type MensagemDoChat,
} from "@/lib/chat-da-equipe/regras";
import {
  COLUNAS_DA_MENSAGEM,
  membrosDaEmpresa,
  mensagemVisivel,
} from "@/lib/chat-da-equipe/servidor";
import { traduzir } from "@/lib/i18n/dicionario";
import { logger } from "@/lib/logger";
import { createAdminClient } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";

interface RouteParams {
  params: Promise<{ id: string }>;
}

export async function PATCH(req: NextRequest, { params }: RouteParams): Promise<Response> {
  const supportDenied = await requireSupportWrite();
  if (supportDenied) return supportDenied;

  const requestId = randomUUID();
  const authz = await requireRole("agent", { requestId, resource: "team_chat" });
  if (!authz.ok) return authz.response;
  const t = (texto: string) => traduzir(texto, authz.user.idioma);
  const { id } = await params;
  const orgId = authz.org.orgId;

  const parsed = edicaoSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return fail("validation_failed", t("Dados inválidos."), 422, { requestId });
  const admin = createAdminClient();

  const achada = await mensagemVisivel(admin, orgId, id, authz.user.id);
  if (!achada) return fail("not_found", t("Mensagem não encontrada."), 404, { requestId });
  const { mensagem, canal } = achada;
  if (!podeEditar(mensagem, authz.user.id)) {
    return fail("forbidden", t("Só quem escreveu pode editar a mensagem."), 403, { requestId });
  }
  if (canal.arquivado_em) {
    return fail(
      "state_conflict",
      t("Este canal está arquivado. Desarquive para conversar nele."),
      409,
      { requestId },
    );
  }
  const corpo = parsed.data.corpo;
  if (!corpo && mensagem.anexos.length === 0) {
    return fail(
      "validation_failed",
      t("A mensagem não pode ficar vazia. Para tirar, apague."),
      422,
      { requestId },
    );
  }

  let membros: string[];
  try {
    membros =
      canal.tipo === "direta"
        ? [canal.pessoa_a, canal.pessoa_b].filter((p): p is string => !!p)
        : (await membrosDaEmpresa(admin, orgId)).map((m) => m.user_id);
  } catch {
    return fail("internal_error", "Erro ao editar a mensagem.", 500, { requestId });
  }

  const { data, error } = await admin
    .from("team_chat_messages")
    .update({
      corpo,
      mencionados: mencionadosDoCorpo(corpo, membros, authz.user.id),
      editada_em: new Date().toISOString(),
    })
    .eq("organization_id", orgId)
    .eq("id", id)
    .is("apagada_em", null)
    .select(COLUNAS_DA_MENSAGEM)
    .single();
  if (error || !data)
    return fail("internal_error", "Erro ao editar a mensagem.", 500, { requestId });

  void audit({
    action: "team_chat.message_edited",
    actorUserId: authz.user.id,
    organizationId: orgId,
    resourceType: "team_chat_message",
    resourceId: id,
    requestId,
    metadata: { canal_id: canal.id },
  });
  return ok(mensagemParaTela(data as unknown as MensagemDoChat), { requestId });
}

export async function DELETE(_req: NextRequest, { params }: RouteParams): Promise<Response> {
  const supportDenied = await requireSupportWrite();
  if (supportDenied) return supportDenied;

  const requestId = randomUUID();
  const authz = await requireRole("agent", { requestId, resource: "team_chat" });
  if (!authz.ok) return authz.response;
  const t = (texto: string) => traduzir(texto, authz.user.idioma);
  const { id } = await params;
  const orgId = authz.org.orgId;
  const admin = createAdminClient();

  const achada = await mensagemVisivel(admin, orgId, id, authz.user.id);
  if (!achada) return fail("not_found", t("Mensagem não encontrada."), 404, { requestId });
  const { mensagem, canal } = achada;
  if (mensagem.apagada_em) return ok(mensagemParaTela(mensagem), { requestId });
  if (!podeApagar(mensagem, authz.user.id, roleAtLeast(authz.org.role, "manager"))) {
    return fail("forbidden", t("Só quem escreveu ou um gerente pode apagar a mensagem."), 403, {
      requestId,
    });
  }

  const { data, error } = await admin
    .from("team_chat_messages")
    .update({
      corpo: "",
      mencionados: [],
      anexos: [] as unknown as never,
      apagada_em: new Date().toISOString(),
      apagada_por: authz.user.id,
    })
    .eq("organization_id", orgId)
    .eq("id", id)
    .select(COLUNAS_DA_MENSAGEM)
    .single();
  if (error || !data)
    return fail("internal_error", "Erro ao apagar a mensagem.", 500, { requestId });

  // Só arquivo DESTA empresa e deste canal sai do bucket. Falhar aqui deixa
  // um órfão que ninguém mais alcança: a mensagem já não aponta para ele.
  const caminhos = mensagem.anexos
    .map((a) => a.caminho)
    .filter((c) => anexoPertenceAoCanal(c, orgId, canal.id));
  if (caminhos.length > 0) {
    const { error: erroRemocao } = await admin.storage.from(BUCKET_DOS_ANEXOS).remove(caminhos);
    if (erroRemocao)
      logger.warn("[chat/apagar] remoção dos anexos falhou", {
        detalhe: erroRemocao.message,
        requestId,
      });
  }

  void audit({
    action: "team_chat.message_deleted",
    actorUserId: authz.user.id,
    organizationId: orgId,
    resourceType: "team_chat_message",
    resourceId: id,
    requestId,
    metadata: {
      canal_id: canal.id,
      de_outra_pessoa: mensagem.autor_id !== authz.user.id,
      anexos: caminhos.length,
    },
  });
  return ok(mensagemParaTela(data as unknown as MensagemDoChat), { requestId });
}
