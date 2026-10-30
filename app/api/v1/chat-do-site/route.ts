import { requireSupportWrite } from "@/lib/impersonate/support";
/**
 * GET   /api/v1/chat-do-site — o chat do site da empresa, se existir (Nautilus).
 * POST  /api/v1/chat-do-site — cria o canal (manager+). Um por empresa.
 * PATCH /api/v1/chat-do-site — troca título, boas-vindas e cor (manager+).
 *
 * O canal é uma linha de `channel_sessions` com `provider = 'site'` e a chave
 * pública em `webhook_path_token` (vai no código colado no site). Nasce com a IA
 * fechada, como todo canal (`metadataInicialDoCanal`): abrir é decisão na tela.
 */
import { randomBytes, randomUUID } from "node:crypto";
import { type NextRequest } from "next/server";

import { metadataInicialDoCanal } from "@/lib/ai/elegibilidade/pre-go-live";
import { audit } from "@/lib/audit";
import { fail, ok } from "@/lib/api/wrappers";
import { requireRole } from "@/lib/auth/require-role";
import { CHANNEL_PROVIDER_SITE } from "@/lib/channels/capabilities";
import { CONFIG_PADRAO, configDoSiteSchema, lerConfigDoSite } from "@/lib/channels/site/visitante";
import { lerLimiteEstourado } from "@/lib/cobranca/limites";
import { traduzir } from "@/lib/i18n/dicionario";
import { createAdminClient } from "@/lib/supabase/admin";
import { encryptWebhookSecret } from "@/lib/webhooks/secrets";

export const dynamic = "force-dynamic";

async function canalDaEmpresa(orgId: string) {
  const { data } = await createAdminClient()
    .from("channel_sessions")
    .select("id, webhook_path_token, metadata, status")
    .eq("organization_id", orgId)
    .eq("provider", CHANNEL_PROVIDER_SITE)
    .is("archived_at", null)
    .limit(1)
    .maybeSingle();
  return data as { id: string; webhook_path_token: string; metadata: unknown; status: string } | null;
}

function comoResposta(c: NonNullable<Awaited<ReturnType<typeof canalDaEmpresa>>>) {
  return { id: c.id, chave: c.webhook_path_token, config: lerConfigDoSite(c.metadata) };
}

export async function GET(): Promise<Response> {
  const requestId = randomUUID();
  const authz = await requireRole("manager", { requestId, resource: "site_chat" });
  if (!authz.ok) return authz.response;
  const canal = await canalDaEmpresa(authz.org.orgId);
  return ok(canal ? comoResposta(canal) : null, { requestId });
}

export async function POST(): Promise<Response> {
  const supportDenied = await requireSupportWrite();
  if (supportDenied) return supportDenied;
  const requestId = randomUUID();
  const authz = await requireRole("manager", { requestId, resource: "site_chat" });
  if (!authz.ok) return authz.response;
  const t = (texto: string) => traduzir(texto, authz.user.idioma);

  const existente = await canalDaEmpresa(authz.org.orgId);
  if (existente) return ok(comoResposta(existente), { requestId });

  const admin = createAdminClient();
  // A coluna exige um segredo de webhook; o chat do site não recebe webhook de
  // provedor, então é um segredo que ninguém usa, só para cumprir o contrato.
  const segredo = await encryptWebhookSecret(admin, randomBytes(32).toString("hex"));
  if (!segredo) return fail("internal_error", t("Cifra indisponível."), 500, { requestId });

  const { data, error } = await admin
    .from("channel_sessions")
    .insert({
      organization_id: authz.org.orgId,
      provider: CHANNEL_PROVIDER_SITE,
      display_name: t("Chat do site"),
      status: "WORKING",
      webhook_secret_encrypted: segredo,
      metadata: { ...metadataInicialDoCanal(), site: CONFIG_PADRAO },
      created_by: authz.user.id,
    })
    .select("id, webhook_path_token, metadata, status")
    .single();
  if (lerLimiteEstourado(error)) {
    return fail("plan_limit", t("O plano da empresa não tem vaga para mais um canal."), 422, { requestId });
  }
  if (error || !data) return fail("internal_error", error?.message ?? "insert_failed", 500, { requestId });

  void audit({
    action: "site_chat.created",
    actorUserId: authz.user.id,
    organizationId: authz.org.orgId,
    resourceType: "channel_session",
    resourceId: (data as { id: string }).id,
    requestId,
  });
  return ok(comoResposta(data as NonNullable<Awaited<ReturnType<typeof canalDaEmpresa>>>), { requestId, status: 201 });
}

export async function PATCH(req: NextRequest): Promise<Response> {
  const supportDenied = await requireSupportWrite();
  if (supportDenied) return supportDenied;
  const requestId = randomUUID();
  const authz = await requireRole("manager", { requestId, resource: "site_chat" });
  if (!authz.ok) return authz.response;
  const t = (texto: string) => traduzir(texto, authz.user.idioma);

  const parsed = configDoSiteSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return fail("validation_failed", t("Dados inválidos."), 422, { requestId });
  const canal = await canalDaEmpresa(authz.org.orgId);
  if (!canal) return fail("not_found", t("O chat do site ainda não foi criado."), 404, { requestId });

  const metadata = { ...((canal.metadata as Record<string, unknown> | null) ?? {}), site: parsed.data };
  const { error } = await createAdminClient()
    .from("channel_sessions")
    .update({ metadata })
    .eq("organization_id", authz.org.orgId)
    .eq("id", canal.id);
  if (error) return fail("internal_error", error.message, 500, { requestId });

  void audit({
    action: "site_chat.updated",
    actorUserId: authz.user.id,
    organizationId: authz.org.orgId,
    resourceType: "channel_session",
    resourceId: canal.id,
    requestId,
  });
  return ok({ ...comoResposta(canal), config: parsed.data }, { requestId });
}
