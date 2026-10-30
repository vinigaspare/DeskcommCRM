import { requireSupportWrite } from "@/lib/impersonate/support";
/**
 * GET  /api/v1/visoes-salvas?tela=inbox|funil|contatos — as visões de QUEM PEDIU, nesta empresa.
 * POST /api/v1/visoes-salvas — salva a visão; com o mesmo nome, substitui os filtros.
 *
 * Nautilus. A tabela é server-only: o cliente de serviço só toca as linhas da
 * organização E da pessoa da sessão, então a visão do colega não aparece nem
 * por id.
 */
import { randomUUID } from "node:crypto";
import { type NextRequest } from "next/server";

import { audit } from "@/lib/audit";
import { fail, ok } from "@/lib/api/wrappers";
import { requireRole } from "@/lib/auth/require-role";
import { traduzir } from "@/lib/i18n/dicionario";
import { createAdminClient } from "@/lib/supabase/admin";
import { MAX_VISOES_POR_TELA, TELAS_COM_VISAO, visaoEntradaSchema, type TelaComVisao } from "@/lib/visoes-salvas/regras";

export const dynamic = "force-dynamic";

const COLUNAS = "id, tela, nome, filtros, created_at";

export async function GET(req: NextRequest): Promise<Response> {
  const requestId = randomUUID();
  const authz = await requireRole("viewer", { requestId, resource: "saved_views" });
  if (!authz.ok) return authz.response;
  const tela = new URL(req.url).searchParams.get("tela");
  if (!TELAS_COM_VISAO.includes(tela as TelaComVisao)) {
    return fail("validation_failed", traduzir("Dados inválidos.", authz.user.idioma), 422, { requestId });
  }
  const { data, error } = await createAdminClient()
    .from("saved_views")
    .select(COLUNAS)
    .eq("organization_id", authz.org.orgId)
    .eq("user_id", authz.user.id)
    .eq("tela", tela as string)
    .order("nome", { ascending: true });
  if (error) return fail("internal_error", "Erro ao listar as visões.", 500, { requestId });
  return ok(data ?? [], { requestId });
}

export async function POST(req: NextRequest): Promise<Response> {
  const supportDenied = await requireSupportWrite();
  if (supportDenied) return supportDenied;

  const requestId = randomUUID();
  const authz = await requireRole("viewer", { requestId, resource: "saved_views" });
  if (!authz.ok) return authz.response;
  const t = (texto: string) => traduzir(texto, authz.user.idioma);

  const parsed = visaoEntradaSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return fail("validation_failed", t("Dados inválidos."), 422, {
      requestId,
      details: parsed.error.flatten().fieldErrors as Record<string, unknown>,
    });
  }
  const { tela, nome, filtros } = parsed.data;
  const admin = createAdminClient();

  const { data: daPessoa, error: erroDeLeitura } = await admin
    .from("saved_views")
    .select("id, nome")
    .eq("organization_id", authz.org.orgId)
    .eq("user_id", authz.user.id)
    .eq("tela", tela);
  if (erroDeLeitura) return fail("internal_error", "Erro ao salvar a visão.", 500, { requestId });
  const linhas = (daPessoa ?? []) as Array<{ id: string; nome: string }>;
  const mesmoNome = linhas.find((v) => v.nome.trim().toLowerCase() === nome.toLowerCase());

  if (mesmoNome) {
    const { data, error } = await admin
      .from("saved_views")
      .update({ filtros, nome })
      .eq("organization_id", authz.org.orgId)
      .eq("user_id", authz.user.id)
      .eq("id", mesmoNome.id)
      .select(COLUNAS)
      .single();
    if (error || !data) return fail("internal_error", "Erro ao salvar a visão.", 500, { requestId });
    void audit({
      action: "saved_view.saved",
      actorUserId: authz.user.id,
      organizationId: authz.org.orgId,
      resourceType: "saved_view",
      resourceId: mesmoNome.id,
      requestId,
      metadata: { tela, substituiu: true },
    });
    return ok(data, { requestId });
  }

  if (linhas.length >= MAX_VISOES_POR_TELA) {
    return fail(
      "saved_views_limit",
      t("Você já tem 30 visões nesta tela. Apague uma antes de salvar outra."),
      422,
      { requestId },
    );
  }
  const { data, error } = await admin
    .from("saved_views")
    .insert({ organization_id: authz.org.orgId, user_id: authz.user.id, tela, nome, filtros })
    .select(COLUNAS)
    .single();
  if (error || !data) return fail("internal_error", "Erro ao salvar a visão.", 500, { requestId });
  void audit({
    action: "saved_view.saved",
    actorUserId: authz.user.id,
    organizationId: authz.org.orgId,
    resourceType: "saved_view",
    resourceId: (data as { id: string }).id,
    requestId,
    metadata: { tela, substituiu: false },
  });
  return ok(data, { requestId, status: 201 });
}
