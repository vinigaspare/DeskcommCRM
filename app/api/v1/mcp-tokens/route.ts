/**
 * GET  /api/v1/mcp-tokens — os tokens de MCP que a pessoa vê: os de uso dela e,
 *   para admin, os de implantação da empresa. Nunca o segredo.
 * POST /api/v1/mcp-tokens — cria um token de uso (para si) ou de implantação
 *   (só admin). O segredo volta UMA vez.
 *
 * Nautilus 6.7. A tabela é só de admin pela RLS, então a escrita e a leitura
 * vão pela chave de serviço DEPOIS da autorização, sempre filtradas pela
 * empresa da sessão e, no de uso, pela própria pessoa. Nada vem do corpo além
 * do tipo e do nome.
 */
import { requireSupportWrite } from "@/lib/impersonate/support";
import { randomUUID } from "node:crypto";
import type { NextRequest } from "next/server";
import { z } from "zod";

import { ok, fail } from "@/lib/api/wrappers";
import { audit } from "@/lib/audit";
import { requireRole } from "@/lib/auth/require-role";
import { ROLE_RANK } from "@/lib/auth/types";
import { traduzir } from "@/lib/i18n/dicionario";
import { ESCOPOS_DO_MCP, novoSegredo, venceEm } from "@/lib/mcp/tokens-de-mcp";
import { createAdminClient } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";

const COLUNAS = "id, name, prefix, tipo, user_id, last_used_at, expires_at, revoked_at, created_at";

const criacaoSchema = z.object({
  tipo: z.enum(["uso", "implantacao"]),
  nome: z.string().trim().min(1).max(80),
});

export async function GET(): Promise<Response> {
  const requestId = randomUUID();
  const authz = await requireRole("viewer", { requestId, resource: "api_tokens" });
  if (!authz.ok) return authz.response;
  const ehAdmin = ROLE_RANK[authz.org.role] >= ROLE_RANK.admin;
  const filtro = ehAdmin
    ? `and(tipo.eq.uso,user_id.eq.${authz.user.id}),tipo.eq.implantacao`
    : `and(tipo.eq.uso,user_id.eq.${authz.user.id})`;
  const { data, error } = await createAdminClient()
    .from("api_tokens")
    .select(COLUNAS)
    .eq("organization_id", authz.org.orgId)
    .or(filtro)
    .order("created_at", { ascending: false });
  if (error) return fail("internal_error", error.message, 500, { requestId });
  return ok(data ?? [], { requestId });
}

export async function POST(req: NextRequest): Promise<Response> {
  const supportDenied = await requireSupportWrite();
  if (supportDenied) return supportDenied;

  const requestId = randomUUID();
  const authz = await requireRole("viewer", { requestId, resource: "api_tokens" });
  if (!authz.ok) return authz.response;
  const t = (texto: string) => traduzir(texto, authz.user.idioma);

  const parsed = criacaoSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return fail("validation_failed", t("Dê um nome ao token."), 422, {
      requestId,
      details: parsed.error.flatten().fieldErrors as Record<string, unknown>,
    });
  }
  const { tipo, nome } = parsed.data;
  if (tipo === "implantacao" && ROLE_RANK[authz.org.role] < ROLE_RANK.admin) {
    return fail("forbidden_role", t("Só quem administra a empresa cria o token de implantação."), 403, { requestId });
  }

  const segredo = novoSegredo();
  const expiresAt = venceEm();
  const { data: criado, error } = await createAdminClient()
    .from("api_tokens")
    .insert({
      organization_id: authz.org.orgId,
      created_by: authz.user.id,
      name: nome,
      prefix: segredo.prefix,
      token_hash: segredo.hashLiteral,
      scopes: [...ESCOPOS_DO_MCP],
      expires_at: expiresAt,
      tipo,
      user_id: tipo === "uso" ? authz.user.id : null,
    })
    .select(COLUNAS)
    .single();
  if (error) {
    if (error.code === "PT409") return fail("api_token_teto_atingido", error.message, 409, { requestId });
    return fail("internal_error", error.message, 500, { requestId });
  }

  await audit({
    action: "token.created",
    actorUserId: authz.user.id,
    organizationId: authz.org.orgId,
    resourceType: "api_token",
    resourceId: (criado as { id: string }).id,
    requestId,
    metadata: { name: nome, prefix: segredo.prefix, tipo, expires_at: expiresAt },
  });

  return ok(
    { ...criado, plaintext: segredo.plaintext, _warning: t("Salve este token agora — ele não será mostrado novamente.") },
    { status: 201, requestId },
  );
}
