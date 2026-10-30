import { requireSupportWrite } from "@/lib/impersonate/support";
/**
 * GET  /api/v1/email/webhook — o webhook de eventos do Resend está cadastrado? (Nautilus)
 * POST /api/v1/email/webhook — cadastra (ou recadastra) o webhook na conta
 *      Resend da plataforma, apontando para `/api/v1/webhooks/resend`, e grava o
 *      segredo de assinatura cifrado em `RESEND_WEBHOOK_SECRET`.
 *
 * É da INSTALAÇÃO, não de uma empresa: só o administrador da plataforma mexe.
 */
import { randomUUID } from "node:crypto";
import { type NextRequest } from "next/server";

import { fail, ok } from "@/lib/api/wrappers";
import { audit } from "@/lib/audit";
import { requireRole } from "@/lib/auth/require-role";
import { escreveComoPlatformAdmin } from "@/lib/auth/types";
import { CHAVE_DO_SEGREDO_DO_WEBHOOK, ResendNaoConfigurado, cadastrarWebhook } from "@/lib/email-marketing/resend";
import { env } from "@/lib/env";
import { traduzir } from "@/lib/i18n/dicionario";
import { gravarPelaTela, valorDaInstalacao } from "@/lib/instalacao/config";

export const dynamic = "force-dynamic";

export async function GET(): Promise<Response> {
  const requestId = randomUUID();
  const authz = await requireRole("admin", { requestId, resource: "email_webhook" });
  if (!authz.ok) return authz.response;
  const { valor } = await valorDaInstalacao(CHAVE_DO_SEGREDO_DO_WEBHOOK);
  return ok({ cadastrado: Boolean(valor), pode_cadastrar: escreveComoPlatformAdmin(authz.user) }, { requestId });
}

export async function POST(req: NextRequest): Promise<Response> {
  const supportDenied = await requireSupportWrite();
  if (supportDenied) return supportDenied;
  const requestId = randomUUID();
  const authz = await requireRole("admin", { requestId, resource: "email_webhook" });
  if (!authz.ok) return authz.response;
  const t = (texto: string) => traduzir(texto, authz.user.idioma);
  if (!escreveComoPlatformAdmin(authz.user)) {
    return fail("forbidden", t("Só o administrador da plataforma cadastra o webhook do e-mail."), 403, { requestId });
  }
  const base = (env.NEXT_PUBLIC_APP_URL || new URL(req.url).origin).replace(/\/$/, "");
  try {
    const { id, segredo } = await cadastrarWebhook(`${base}/api/v1/webhooks/resend`);
    const gravou = await gravarPelaTela(CHAVE_DO_SEGREDO_DO_WEBHOOK, segredo, { ehSegredo: true, ator: authz.user.id });
    if (!gravou.ok) return fail("internal_error", t("Não deu para guardar o segredo do webhook."), 500, { requestId });
    void audit({
      action: "email.webhook_cadastrado",
      actorUserId: authz.user.id,
      organizationId: authz.org.orgId,
      resourceType: "email_webhook",
      resourceId: id,
      requestId,
      metadata: { endpoint: `${base}/api/v1/webhooks/resend` },
    });
    return ok({ cadastrado: true }, { requestId });
  } catch (erro) {
    if (erro instanceof ResendNaoConfigurado) {
      return fail("email_nao_configurado", t("O envio de e-mail da plataforma não está configurado."), 503, { requestId });
    }
    return fail("internal_error", erro instanceof Error ? erro.message : "falhou", 502, { requestId });
  }
}
