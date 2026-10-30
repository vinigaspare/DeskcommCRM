import { requireSupportWrite } from "@/lib/impersonate/support";
/**
 * POST /api/v1/email/dominios/[id]/conferir — pede ao Resend para olhar o DNS do
 * domínio de novo e devolve o estado (Nautilus).
 */
import { randomUUID } from "node:crypto";
import { type NextRequest } from "next/server";

import { fail, ok } from "@/lib/api/wrappers";
import { requireRole } from "@/lib/auth/require-role";
import { conferirDominio } from "@/lib/email-marketing/dominios";
import { traduzir } from "@/lib/i18n/dicionario";
import { createAdminClient } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";

export async function POST(_req: NextRequest, { params }: { params: Promise<{ id: string }> }): Promise<Response> {
  const supportDenied = await requireSupportWrite();
  if (supportDenied) return supportDenied;
  const requestId = randomUUID();
  const authz = await requireRole("admin", { requestId, resource: "email_dominios" });
  if (!authz.ok) return authz.response;
  const t = (texto: string) => traduzir(texto, authz.user.idioma);
  const { id } = await params;
  const dominio = await conferirDominio(createAdminClient(), authz.org.orgId, id);
  if (!dominio) return fail("not_found", t("Domínio não encontrado."), 404, { requestId });
  return ok(dominio, { requestId });
}
