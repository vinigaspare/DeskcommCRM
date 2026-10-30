import { requireSupportWrite } from "@/lib/impersonate/support";
/**
 * GET  /api/v1/email/dominios — os domínios de envio da empresa (Nautilus).
 * POST /api/v1/email/dominios — conecta um domínio: cria na conta Resend da
 *      plataforma e devolve os registros DNS para a empresa pôr no provedor.
 *
 * Tabela só do servidor: a organização vem da sessão, nunca do corpo.
 * Ligar um domínio que já existe na conta só o administrador da plataforma pode
 * (`lib/email-marketing/dominios.ts`).
 */
import { randomUUID } from "node:crypto";
import { type NextRequest } from "next/server";
import { z } from "zod";

import { fail, ok } from "@/lib/api/wrappers";
import { audit } from "@/lib/audit";
import { requireRole } from "@/lib/auth/require-role";
import { escreveComoPlatformAdmin } from "@/lib/auth/types";
import { conectarDominio, listarDominios } from "@/lib/email-marketing/dominios";
import { ResendNaoConfigurado } from "@/lib/email-marketing/resend";
import { traduzir } from "@/lib/i18n/dicionario";
import { createAdminClient } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";

const Corpo = z.object({ dominio: z.string().trim().min(3).max(253) });

export async function GET(): Promise<Response> {
  const requestId = randomUUID();
  const authz = await requireRole("manager", { requestId, resource: "email_dominios" });
  if (!authz.ok) return authz.response;
  try {
    return ok(await listarDominios(createAdminClient(), authz.org.orgId), { requestId });
  } catch {
    return fail("internal_error", "Erro ao listar os domínios.", 500, { requestId });
  }
}

export async function POST(req: NextRequest): Promise<Response> {
  const supportDenied = await requireSupportWrite();
  if (supportDenied) return supportDenied;
  const requestId = randomUUID();
  const authz = await requireRole("admin", { requestId, resource: "email_dominios" });
  if (!authz.ok) return authz.response;
  const t = (texto: string) => traduzir(texto, authz.user.idioma);
  const parsed = Corpo.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return fail("validation_failed", t("Dados inválidos."), 422, { requestId });

  try {
    const r = await conectarDominio(createAdminClient(), {
      organizationId: authz.org.orgId,
      dominio: parsed.data.dominio,
      userId: authz.user.id,
      ehAdminDaPlataforma: escreveComoPlatformAdmin(authz.user),
    });
    if (!r.ok) return fail("email_dominio_invalido", t(r.mensagem), r.motivo === "formato" ? 422 : 409, { requestId, details: { motivo: r.motivo } });
    void audit({
      action: "email.dominio_conectado",
      actorUserId: authz.user.id,
      organizationId: authz.org.orgId,
      resourceType: "email_dominio",
      resourceId: r.dominio.id,
      requestId,
      metadata: { dominio: r.dominio.dominio, status: r.dominio.status },
    });
    return ok(r.dominio, { requestId, status: 201 });
  } catch (erro) {
    if (erro instanceof ResendNaoConfigurado) {
      return fail("email_nao_configurado", t("O envio de e-mail da plataforma não está configurado."), 503, { requestId });
    }
    throw erro;
  }
}
