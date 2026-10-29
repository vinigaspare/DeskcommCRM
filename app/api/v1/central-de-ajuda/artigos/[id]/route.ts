import { requireSupportWrite } from "@/lib/impersonate/support";
/**
 * PATCH  /api/v1/central-de-ajuda/artigos/[id] — edita, publica ou despublica (manager+).
 * DELETE /api/v1/central-de-ajuda/artigos/[id] — apaga (manager+).
 *
 * Nautilus. O endereço (`slug`) não muda quando o título muda: link que o
 * cliente já guardou continua abrindo o artigo. Toda mudança pede a reindexação
 * da fonte "Central de ajuda".
 */
import { randomUUID } from "node:crypto";
import { type NextRequest } from "next/server";

import { audit } from "@/lib/audit";
import { fail, ok } from "@/lib/api/wrappers";
import { requireRole } from "@/lib/auth/require-role";
import { pedirReindexacaoDaCentral } from "@/lib/central-de-ajuda/fonte";
import { artigoPatchSchema } from "@/lib/central-de-ajuda/regras";
import { traduzir } from "@/lib/i18n/dicionario";
import { createAdminClient } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";

const COLUNAS = "id, titulo, slug, categoria, corpo, publicado, publicado_em, updated_at";

interface RouteParams {
  params: Promise<{ id: string }>;
}

export async function PATCH(req: NextRequest, { params }: RouteParams): Promise<Response> {
  const supportDenied = await requireSupportWrite();
  if (supportDenied) return supportDenied;

  const requestId = randomUUID();
  const authz = await requireRole("manager", { requestId, resource: "help_articles" });
  if (!authz.ok) return authz.response;
  const t = (texto: string) => traduzir(texto, authz.user.idioma);
  const { id } = await params;

  const parsed = artigoPatchSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return fail("validation_failed", t("Dados inválidos."), 422, {
      requestId,
      details: parsed.error.flatten().fieldErrors as Record<string, unknown>,
    });
  }
  const admin = createAdminClient();
  const { data: antes } = await admin
    .from("help_articles")
    .select("publicado, publicado_em")
    .eq("organization_id", authz.org.orgId)
    .eq("id", id)
    .maybeSingle();
  if (!antes) return fail("not_found", t("Artigo não encontrado."), 404, { requestId });
  const a = antes as { publicado: boolean; publicado_em: string | null };

  const mudancas: Record<string, unknown> = { ...parsed.data, updated_by: authz.user.id };
  if (parsed.data.publicado === true && !a.publicado) mudancas.publicado_em = new Date().toISOString();
  const { data, error } = await admin
    .from("help_articles")
    .update(mudancas)
    .eq("organization_id", authz.org.orgId)
    .eq("id", id)
    .select(COLUNAS)
    .single();
  if (error || !data) return fail("internal_error", "Erro ao salvar o artigo.", 500, { requestId });

  await pedirReindexacaoDaCentral(admin, authz.org.orgId, "artigo_editado");
  void audit({
    action: "help_article.saved",
    actorUserId: authz.user.id,
    organizationId: authz.org.orgId,
    resourceType: "help_article",
    resourceId: id,
    requestId,
    metadata: { publicado: (data as { publicado: boolean }).publicado, criado: false },
  });
  return ok(data, { requestId });
}

export async function DELETE(_req: NextRequest, { params }: RouteParams): Promise<Response> {
  const supportDenied = await requireSupportWrite();
  if (supportDenied) return supportDenied;

  const requestId = randomUUID();
  const authz = await requireRole("manager", { requestId, resource: "help_articles" });
  if (!authz.ok) return authz.response;
  const { id } = await params;

  const admin = createAdminClient();
  const { data, error } = await admin
    .from("help_articles")
    .delete()
    .eq("organization_id", authz.org.orgId)
    .eq("id", id)
    .select("id")
    .maybeSingle();
  if (error) return fail("internal_error", "Erro ao apagar o artigo.", 500, { requestId });
  if (!data) return fail("not_found", traduzir("Artigo não encontrado.", authz.user.idioma), 404, { requestId });

  await pedirReindexacaoDaCentral(admin, authz.org.orgId, "artigo_apagado");
  void audit({
    action: "help_article.deleted",
    actorUserId: authz.user.id,
    organizationId: authz.org.orgId,
    resourceType: "help_article",
    resourceId: id,
    requestId,
  });
  return ok({ id }, { requestId });
}
