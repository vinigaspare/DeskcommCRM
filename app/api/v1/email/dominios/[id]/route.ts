import { requireSupportWrite } from "@/lib/impersonate/support";
/**
 * DELETE /api/v1/email/dominios/[id] — remove um domínio de envio que ainda não
 * verificou (Nautilus): sai da conta Resend da plataforma e da lista da empresa.
 *
 * Só o domínio da própria empresa (a organização vem da sessão) e só o que não
 * verificou: o verificado e o que uma campanha usa ficam, com o motivo na
 * resposta. A regra mora em `lib/email-marketing/dominios.ts`.
 */
import { randomUUID } from "node:crypto";
import { type NextRequest } from "next/server";
import { z } from "zod";

import { fail, ok } from "@/lib/api/wrappers";
import { audit } from "@/lib/audit";
import { requireRole } from "@/lib/auth/require-role";
import { removerDominio } from "@/lib/email-marketing/dominios";
import { ResendNaoConfigurado } from "@/lib/email-marketing/resend";
import { traduzir } from "@/lib/i18n/dicionario";
import { createAdminClient } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";

const Id = z.string().uuid();

export async function DELETE(_req: NextRequest, { params }: { params: Promise<{ id: string }> }): Promise<Response> {
  const supportDenied = await requireSupportWrite();
  if (supportDenied) return supportDenied;
  const requestId = randomUUID();
  const authz = await requireRole("admin", { requestId, resource: "email_dominios" });
  if (!authz.ok) return authz.response;
  const t = (texto: string) => traduzir(texto, authz.user.idioma);
  const id = Id.safeParse((await params).id);
  if (!id.success) return fail("not_found", t("Domínio não encontrado."), 404, { requestId });
  const dominioId = id.data;

  try {
    const r = await removerDominio(createAdminClient(), authz.org.orgId, dominioId);
    if (!r.ok) {
      const status = r.motivo === "nao_encontrado" ? 404 : r.motivo === "recusado" ? 502 : 409;
      return fail(r.motivo === "nao_encontrado" ? "not_found" : "email_dominio_invalido", t(r.mensagem), status, {
        requestId,
        details: { motivo: r.motivo },
      });
    }
    void audit({
      action: "email.dominio_removido",
      actorUserId: authz.user.id,
      organizationId: authz.org.orgId,
      resourceType: "email_dominio",
      resourceId: dominioId,
      requestId,
      metadata: { dominio: r.dominio },
    });
    return ok({ id: dominioId, removido: true }, { requestId });
  } catch (erro) {
    if (erro instanceof ResendNaoConfigurado) {
      return fail("email_nao_configurado", t("O envio de e-mail da plataforma não está configurado."), 503, { requestId });
    }
    throw erro;
  }
}
