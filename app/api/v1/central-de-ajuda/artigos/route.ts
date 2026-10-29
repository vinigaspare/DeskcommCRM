import { requireSupportWrite } from "@/lib/impersonate/support";
/**
 * GET  /api/v1/central-de-ajuda/artigos — os artigos da empresa, rascunhos inclusive.
 * POST /api/v1/central-de-ajuda/artigos — cria um artigo (manager+).
 *
 * Nautilus. A tabela é server-only: o cliente de serviço só toca a organização
 * da sessão. Todo artigo salvo pede a reindexação da fonte "Central de ajuda",
 * para a IA ler o mesmo texto que o cliente lê na página pública.
 */
import { randomUUID } from "node:crypto";
import { type NextRequest } from "next/server";

import { audit } from "@/lib/audit";
import { fail, ok } from "@/lib/api/wrappers";
import { requireRole } from "@/lib/auth/require-role";
import { pedirReindexacaoDaCentral } from "@/lib/central-de-ajuda/fonte";
import { artigoSchema, slugDoTitulo, slugLivre } from "@/lib/central-de-ajuda/regras";
import { traduzir } from "@/lib/i18n/dicionario";
import { createAdminClient } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";

const COLUNAS = "id, titulo, slug, categoria, corpo, publicado, publicado_em, updated_at";

export async function GET(): Promise<Response> {
  const requestId = randomUUID();
  const authz = await requireRole("agent", { requestId, resource: "help_articles" });
  if (!authz.ok) return authz.response;
  const { data, error } = await createAdminClient()
    .from("help_articles")
    .select(COLUNAS)
    .eq("organization_id", authz.org.orgId)
    .order("categoria", { ascending: true })
    .order("titulo", { ascending: true });
  if (error) return fail("internal_error", "Erro ao listar os artigos.", 500, { requestId });
  return ok(data ?? [], { requestId });
}

export async function POST(req: NextRequest): Promise<Response> {
  const supportDenied = await requireSupportWrite();
  if (supportDenied) return supportDenied;

  const requestId = randomUUID();
  const authz = await requireRole("manager", { requestId, resource: "help_articles" });
  if (!authz.ok) return authz.response;
  const t = (texto: string) => traduzir(texto, authz.user.idioma);

  const parsed = artigoSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return fail("validation_failed", t("Dados inválidos."), 422, {
      requestId,
      details: parsed.error.flatten().fieldErrors as Record<string, unknown>,
    });
  }
  const admin = createAdminClient();
  const { data: existentes } = await admin
    .from("help_articles")
    .select("slug")
    .eq("organization_id", authz.org.orgId);
  const slug = slugLivre(
    slugDoTitulo(parsed.data.titulo),
    ((existentes ?? []) as Array<{ slug: string }>).map((a) => a.slug),
  );

  const { data, error } = await admin
    .from("help_articles")
    .insert({
      organization_id: authz.org.orgId,
      ...parsed.data,
      slug,
      publicado_em: parsed.data.publicado ? new Date().toISOString() : null,
      created_by: authz.user.id,
      updated_by: authz.user.id,
    })
    .select(COLUNAS)
    .single();
  if (error || !data) return fail("internal_error", "Erro ao criar o artigo.", 500, { requestId });

  await pedirReindexacaoDaCentral(admin, authz.org.orgId, "artigo_criado");
  void audit({
    action: "help_article.saved",
    actorUserId: authz.user.id,
    organizationId: authz.org.orgId,
    resourceType: "help_article",
    resourceId: (data as { id: string }).id,
    requestId,
    metadata: { publicado: parsed.data.publicado, criado: true },
  });
  return ok(data, { requestId, status: 201 });
}
