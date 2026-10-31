import { requireSupportWrite } from "@/lib/impersonate/support";
/**
 * GET    /api/v1/canal-instagram — a conta do Instagram conectada, se houver (Nautilus).
 * DELETE /api/v1/canal-instagram — desconecta: a sessão é arquivada (manager+).
 *
 * Conectar é pelo login do Instagram (`/conectar` → Instagram → `/retorno`).
 * O token nunca volta para a tela. O administrador da plataforma vê também os
 * dados para cadastrar o webhook no painel da Meta (URL e "Verificar token").
 */
import { randomUUID } from "node:crypto";

import { audit } from "@/lib/audit";
import { fail, ok } from "@/lib/api/wrappers";
import { requireRole } from "@/lib/auth/require-role";
import { escreveComoPlatformAdmin } from "@/lib/auth/types";
import { CHANNEL_PROVIDER_INSTAGRAM } from "@/lib/channels/capabilities";
import { fecharAvisoDePausaDoCanalArquivado } from "@/lib/channels/central-de-pausa";
import { desassinarConta } from "@/lib/channels/instagram/api";
import { appDoInstagram, tokenDeVerificacao, urlDoRetorno, urlDoWebhook } from "@/lib/channels/instagram/app";
import { contaDaEmpresa, lerMetadataDoInstagram } from "@/lib/channels/instagram/conta";
import { createAdminClient } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

async function linhaDaEmpresa(orgId: string) {
  const { data } = await createAdminClient()
    .from("channel_sessions")
    .select("id, instagram_account_id, instagram_token_expira_em, metadata, status, status_reason")
    .eq("organization_id", orgId)
    .eq("provider", CHANNEL_PROVIDER_INSTAGRAM)
    .is("archived_at", null)
    .limit(1)
    .maybeSingle();
  return data as {
    id: string;
    instagram_account_id: string;
    instagram_token_expira_em: string | null;
    metadata: Record<string, unknown> | null;
    status: string;
    status_reason: string | null;
  } | null;
}

export async function GET(): Promise<Response> {
  const requestId = randomUUID();
  const authz = await requireRole("manager", { requestId, resource: "instagram_channel" });
  if (!authz.ok) return authz.response;
  const [linha, app] = await Promise.all([linhaDaEmpresa(authz.org.orgId), appDoInstagram()]);
  const ig = linha ? lerMetadataDoInstagram(linha.metadata) : null;
  return ok(
    {
      conta: linha
        ? {
            id: linha.id,
            usuario: ig?.usuario ?? null,
            nome: ig?.nome ?? null,
            foto: ig?.foto ?? null,
            conectadoEm: ig?.conectadoEm ?? null,
            assinados: ig?.assinados ?? [],
            erro: ig?.erro ?? null,
            expiraEm: linha.instagram_token_expira_em,
            status: linha.status,
            motivo: linha.status_reason,
          }
        : null,
      appConfigurado: Boolean(app),
      plataforma: escreveComoPlatformAdmin(authz.user)
        ? { urlDoWebhook: await urlDoWebhook(), tokenDeVerificacao: tokenDeVerificacao(), urlDoRetorno: await urlDoRetorno() }
        : null,
    },
    { requestId },
  );
}

export async function DELETE(): Promise<Response> {
  const supportDenied = await requireSupportWrite();
  if (supportDenied) return supportDenied;
  const requestId = randomUUID();
  const authz = await requireRole("manager", { requestId, resource: "instagram_channel" });
  if (!authz.ok) return authz.response;
  const admin = createAdminClient();
  const linha = await linhaDaEmpresa(authz.org.orgId);
  if (!linha) return ok({ conta: null }, { requestId });
  // Tira a conta dos eventos deste app. O Motor de DM e outros apps não mudam:
  // a assinatura é por app. Falhar aqui não impede desconectar.
  // Token de outro sistema (`tokenCompartilhado`): a assinatura é dele, fica.
  const conta = await contaDaEmpresa(admin, authz.org.orgId);
  if (conta && !conta.instagram.tokenCompartilhado) await desassinarConta(conta.token).catch(() => undefined);
  const { error } = await admin
    .from("channel_sessions")
    .update({ archived_at: new Date().toISOString(), status: "STOPPED", instagram_token_encrypted: null })
    .eq("organization_id", authz.org.orgId)
    .eq("id", linha.id);
  if (error) return fail("internal_error", error.message, 500, { requestId });
  await fecharAvisoDePausaDoCanalArquivado(admin, { id: linha.id, organization_id: authz.org.orgId });
  void audit({
    action: "instagram_channel.disconnected",
    actorUserId: authz.user.id,
    organizationId: authz.org.orgId,
    resourceType: "channel_session",
    resourceId: linha.id,
    requestId,
  });
  return ok({ conta: null }, { requestId });
}
