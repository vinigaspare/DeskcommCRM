/**
 * GET /api/v1/canal-instagram/conectar — começa o login do Instagram (manager+).
 *
 * Leva a pessoa para a tela de autorização do Instagram com o `state` assinado
 * (empresa, pessoa e a tela para onde voltar). O retorno chega em
 * `/api/v1/canal-instagram/retorno`, que confere a assinatura.
 */
import { randomUUID } from "node:crypto";
import { NextResponse } from "next/server";

import { fail } from "@/lib/api/wrappers";
import { requireRole } from "@/lib/auth/require-role";
import { appDoInstagram, assinarEstado, urlDoRetorno } from "@/lib/channels/instagram/app";
import { urlDeAutorizacao } from "@/lib/channels/instagram/api";
import { env } from "@/lib/env";
import { requireSupportWrite } from "@/lib/impersonate/support";
import { traduzir } from "@/lib/i18n/dicionario";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET(): Promise<Response> {
  const supportDenied = await requireSupportWrite();
  if (supportDenied) return supportDenied;
  const requestId = randomUUID();
  const authz = await requireRole("manager", { requestId, resource: "instagram_channel" });
  if (!authz.ok) return authz.response;
  const app = await appDoInstagram();
  if (!app) {
    return fail(
      "instagram_nao_configurado",
      traduzir("O app do Instagram ainda não foi configurado pelo administrador da plataforma.", authz.user.idioma),
      503,
      { requestId },
    );
  }
  const volta = `${env.NEXT_PUBLIC_APP_URL.replace(/\/+$/, "")}/app/settings/instagram`;
  const estado = assinarEstado({ org: authz.org.orgId, usuario: authz.user.id, volta });
  return NextResponse.redirect(urlDeAutorizacao(app.appId, await urlDoRetorno(), estado));
}
