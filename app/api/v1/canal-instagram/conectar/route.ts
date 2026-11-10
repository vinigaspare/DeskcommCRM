/**
 * GET /api/v1/canal-instagram/conectar — começa o login do Instagram (manager+).
 *
 * Leva a pessoa para a tela de autorização do Instagram com o `state` assinado
 * (empresa, pessoa, sessão e a tela para onde voltar) e grava no navegador o
 * cookie de vínculo, no caminho do retorno. O retorno chega em
 * `/api/v1/canal-instagram/retorno`, que confere a assinatura, o vínculo do
 * navegador e queima o nonce.
 */
import { randomUUID } from "node:crypto";
import { NextResponse } from "next/server";

import { fail } from "@/lib/api/wrappers";
import { requireRole } from "@/lib/auth/require-role";
import {
  appDoInstagram,
  assinarEstado,
  caminhoDoRetorno,
  lerEstado,
  urlDoRetorno,
  VALIDADE_DO_VINCULO_DO_LOGIN_S,
  vinculoDoLogin,
} from "@/lib/channels/instagram/app";
import { NOME_DO_VINCULO } from "@/lib/agenda/google/vinculo";
import { urlDeAutorizacao } from "@/lib/channels/instagram/api";
import { env } from "@/lib/env";
import { authenticatedSessionId, requireSupportWrite } from "@/lib/impersonate/support";
import { cookieSecure } from "@/lib/supabase/cookie-secure";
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
  const sessao = await authenticatedSessionId().catch(() => undefined);
  const estado = assinarEstado({ org: authz.org.orgId, usuario: authz.user.id, volta, ...(sessao ? { sessao } : {}) });
  const resposta = NextResponse.redirect(urlDeAutorizacao(app.appId, await urlDoRetorno(), estado));
  // O retorno só aceita o `state` que volta para este navegador.
  resposta.cookies.set(NOME_DO_VINCULO, vinculoDoLogin(lerEstado(estado)!.n), {
    httpOnly: true,
    sameSite: "lax",
    secure: cookieSecure(),
    path: await caminhoDoRetorno(),
    maxAge: VALIDADE_DO_VINCULO_DO_LOGIN_S,
  });
  return resposta;
}
