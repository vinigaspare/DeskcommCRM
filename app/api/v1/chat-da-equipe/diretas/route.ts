import { requireSupportWrite } from "@/lib/impersonate/support";
/**
 * POST /api/v1/chat-da-equipe/diretas — abre a conversa direta com um colega
 *      (`{ com: <user_id> }`) e devolve o canal dela. A mesma dupla tem uma
 *      conversa só: pedir de novo devolve a que já existe (200); a primeira vez
 *      cria (201).
 *
 * Nautilus. O colega precisa ser membro ativo desta empresa e não ser só
 * leitor; consigo mesmo não abre. O par vem da sessão e do corpo, mas a
 * organização vem só da sessão: a Beta não abre conversa com ninguém da Alfa.
 */
import { randomUUID } from "node:crypto";
import { type NextRequest } from "next/server";

import { audit } from "@/lib/audit";
import { fail, ok } from "@/lib/api/wrappers";
import { requireRole } from "@/lib/auth/require-role";
import { diretaEntradaSchema, outraPessoa, parDaDireta, type CanalDoChat } from "@/lib/chat-da-equipe/regras";
import { COLUNAS_DO_CANAL, membrosDaEmpresa } from "@/lib/chat-da-equipe/servidor";
import { traduzir } from "@/lib/i18n/dicionario";
import { createAdminClient } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest): Promise<Response> {
  const supportDenied = await requireSupportWrite();
  if (supportDenied) return supportDenied;

  const requestId = randomUUID();
  const authz = await requireRole("agent", { requestId, resource: "team_chat" });
  if (!authz.ok) return authz.response;
  const t = (texto: string) => traduzir(texto, authz.user.idioma);

  const parsed = diretaEntradaSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return fail("validation_failed", t("Dados inválidos."), 422, { requestId });
  const com = parsed.data.com.toLowerCase();
  if (com === authz.user.id.toLowerCase()) {
    return fail("validation_failed", t("Escolha um colega para conversar."), 422, { requestId });
  }

  const admin = createAdminClient();
  let membros: string[];
  try {
    membros = (await membrosDaEmpresa(admin, authz.org.orgId)).map((m) => m.user_id.toLowerCase());
  } catch {
    return fail("internal_error", "Erro ao abrir a conversa.", 500, { requestId });
  }
  // Colega de outra empresa e id inventado dão o mesmo 404.
  if (!membros.includes(com)) return fail("not_found", t("Pessoa não encontrada."), 404, { requestId });

  const par = parDaDireta(authz.user.id, com);
  const existente = async () =>
    (
      await admin
        .from("team_chat_channels")
        .select(COLUNAS_DO_CANAL)
        .eq("organization_id", authz.org.orgId)
        .eq("tipo", "direta")
        .eq("pessoa_a", par.pessoa_a)
        .eq("pessoa_b", par.pessoa_b)
        .maybeSingle()
    ).data as CanalDoChat | null;
  const resposta = (canal: CanalDoChat, status: 200 | 201) =>
    ok({ ...canal, nao_lidas: 0, mencoes: 0, com: outraPessoa(canal, authz.user.id) }, { requestId, status });

  const ja = await existente();
  if (ja) return resposta(ja, 200);

  const { data, error } = await admin
    .from("team_chat_channels")
    .insert({ organization_id: authz.org.orgId, tipo: "direta", nome: null, criado_por: authz.user.id, ...par })
    .select(COLUNAS_DO_CANAL)
    .single();
  if (error || !data) {
    // Os dois abrindo a conversa ao mesmo tempo: o índice único decide, e o segundo lê.
    if (error?.code === "23505") {
      const outra = await existente();
      if (outra) return resposta(outra, 200);
    }
    return fail("internal_error", "Erro ao abrir a conversa.", 500, { requestId });
  }
  const canal = data as CanalDoChat;
  void audit({
    action: "team_chat.direct_opened",
    actorUserId: authz.user.id,
    organizationId: authz.org.orgId,
    resourceType: "team_chat_channel",
    resourceId: canal.id,
    requestId,
    metadata: { com },
  });
  return resposta(canal, 201);
}
