import { supportCallbackWriteAllowed } from "@/lib/impersonate/support";
/**
 * GET /api/v1/integrations/nuvemshop/callback
 *
 * OAuth callback. Validates state, exchanges code for token, encrypts it,
 * upserts tenant_integrations, and registers the 8 mandatory webhooks.
 *
 * Failure modes redirect back to the UI with `?error=<code>`. The action is
 * audited either way.
 */

import { randomBytes, randomUUID } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { env } from "@/lib/env";
import { audit } from "@/lib/audit";
import { createAdminClient } from "@/lib/supabase/admin";
import { getConfig, SUBSCRIBED_EVENTS, eventToSlug } from "@/lib/nuvemshop/config";
import { exchangeCodeForToken } from "@/lib/nuvemshop/oauth";
import { NuvemshopApiClient } from "@/lib/nuvemshop/api-client";
import { verifyState } from "@/lib/nuvemshop/state";
import { lojaEmOutraEmpresa } from "@/lib/nuvemshop/loja";
import { NOME_DO_VINCULO, vinculoConfere } from "@/lib/agenda/google/vinculo";

export const dynamic = "force-dynamic";

function redirectTo(path: string): NextResponse {
  const base = env.NEXT_PUBLIC_APP_URL || "http://localhost:3000";
  return NextResponse.redirect(new URL(path, base));
}

export async function GET(req: NextRequest): Promise<NextResponse> {
  const url = new URL(req.url);
  const code = url.searchParams.get("code");
  const stateParam = url.searchParams.get("state");

  const cfg = getConfig();
  if (!cfg) {
    return redirectTo(`/app/integrations/nuvemshop?error=not_configured`);
  }

  const state = verifyState(stateParam);
  if (!state) {
    await audit({
      action: "nuvemshop.oauth_failed",
      metadata: { reason: "invalid_state" },
    });
    return redirectTo(`/app/integrations/nuvemshop?error=invalid_state`);
  }

  // O navegador que volta é o que saiu: o cookie de vínculo é gravado por
  // `connectNuvemshop` na sessão de quem iniciou e só casa com o nonce deste
  // `state`. Antes da queima do nonce, como no Google: queimar primeiro daria a
  // quem tem um `state` alheio como derrubar a volta legítima.
  if (!vinculoConfere(req.cookies.get(NOME_DO_VINCULO)?.value, state.nonce, env.INTERNAL_SECRET)) {
    await audit({
      action: "nuvemshop.oauth_failed",
      organizationId: state.orgId,
      metadata: { reason: "browser_mismatch" },
    });
    return redirectTo(`/app/integrations/nuvemshop?error=navegador_diferente`);
  }

  if (!code) {
    await audit({
      action: "nuvemshop.oauth_failed",
      organizationId: state.orgId,
      metadata: { reason: "missing_code" },
    });
    return redirectTo(`/app/integrations/nuvemshop?error=missing_code`);
  }

  if (!(await supportCallbackWriteAllowed(state.orgId, state.userId, state.authSessionId, "admin", { adminDaPlataforma: true }))) return redirectTo("/app/integrations/nuvemshop?error=invalid_state");

  const admin = createAdminClient();

  // O retorno vale UMA vez: o nonce do `state` é queimado ANTES da troca, na
  // mesma tabela e pela mesma razão do callback do Google Agenda
  // (`app/api/v1/agenda/google/callback/route.ts`). Todo `state` emitido hoje
  // carrega a pessoa (`connectNuvemshop`); sem ela não há linha a gravar, e
  // sem gravar não há uso único a garantir — recusa, como qualquer outro erro.
  const { error: erroDoNonce } = state.userId
    ? await admin.from("calendar_oauth_nonces").insert({
        nonce: state.nonce,
        organization_id: state.orgId,
        user_id: state.userId,
        expira_em: new Date(state.expMs).toISOString(),
      })
    : { error: { code: "sem_pessoa" } };
  if (erroDoNonce) {
    await audit({
      action: "nuvemshop.oauth_failed",
      organizationId: state.orgId,
      metadata: { reason: erroDoNonce.code === "23505" ? "state_reused" : "nonce_unavailable" },
    });
    return redirectTo(`/app/integrations/nuvemshop?error=invalid_state`);
  }

  // Exchange code for access token.
  const tokenRes = await exchangeCodeForToken(code, cfg);
  if (!tokenRes.ok) {
    await audit({
      action: "nuvemshop.oauth_failed",
      organizationId: state.orgId,
      metadata: { reason: tokenRes.error, status: tokenRes.status ?? null },
    });
    return redirectTo(`/app/integrations/nuvemshop?error=${tokenRes.error}`);
  }

  const { accessToken, scope, storeId } = tokenRes;

  // Uma loja, uma empresa. Ligada em outra, a conexão daqui é recusada (quem
  // resolve é o administrador da instalação); desligada lá, a loja é liberada.
  const lojaAqui = await lojaEmOutraEmpresa(admin, String(storeId), state.orgId);
  if (lojaAqui !== "livre") {
    await audit({
      action: "nuvemshop.oauth_failed",
      organizationId: state.orgId,
      metadata: { reason: lojaAqui === "ligada_em_outra" ? "store_in_other_organization" : "store_lookup_failed", store_id: storeId },
    });
    return redirectTo(
      `/app/integrations/nuvemshop?error=${lojaAqui === "ligada_em_outra" ? "loja_em_outra_empresa" : "db_upsert_failed"}`,
    );
  }

  // Encrypt access token + webhook secret (we keep the client_secret in env, but
  // tenant_integrations.webhook_secret_encrypted is NOT NULL — we store the
  // app's client_secret encrypted so the webhook handler can read it via the
  // same per-row decrypt path used by other providers). This also keeps the
  // door open for per-tenant rotation later.
  const encrypted = await admin.rpc("fn_encrypt_oauth", { plaintext: accessToken });
  if (encrypted.error || !encrypted.data) {
    await audit({
      action: "nuvemshop.oauth_failed",
      organizationId: state.orgId,
      metadata: { reason: "encrypt_failed", error: encrypted.error?.message ?? "no_data" },
    });
    return redirectTo(`/app/integrations/nuvemshop?error=encrypt_failed`);
  }
  const webhookSecretEnc = await admin.rpc("fn_encrypt_oauth", {
    plaintext: cfg.clientSecret,
  });
  if (webhookSecretEnc.error || !webhookSecretEnc.data) {
    await audit({
      action: "nuvemshop.oauth_failed",
      organizationId: state.orgId,
      metadata: {
        reason: "encrypt_failed",
        error: webhookSecretEnc.error?.message ?? "no_data",
      },
    });
    return redirectTo(`/app/integrations/nuvemshop?error=encrypt_failed`);
  }

  const webhookPathToken = randomBytes(24).toString("hex");
  const scopes = scope ? scope.split(/[\s,]+/).filter(Boolean) : [];

  // Upsert tenant_integrations row.
  const { data: integration, error: upsertErr } = await admin
    .from("tenant_integrations")
    .upsert(
      {
        organization_id: state.orgId,
        provider: "nuvemshop",
        oauth_access_token_encrypted: encrypted.data,
        scopes,
        status: "healthy",
        store_metadata: { store_id: storeId },
        webhook_path_token: webhookPathToken,
        webhook_secret_encrypted: webhookSecretEnc.data,
        webhook_subscriptions: {},
        last_sync_at: new Date().toISOString(),
      },
      { onConflict: "organization_id,provider" },
    ).select("id").single();

  if (upsertErr) {
    // 23505 aqui é o índice único da loja: outra empresa ligou a mesma loja
    // entre a conferência acima e esta gravação.
    const emOutra = upsertErr.code === "23505";
    await audit({
      action: "nuvemshop.oauth_failed",
      organizationId: state.orgId,
      metadata: { reason: emOutra ? "store_in_other_organization" : "db_upsert_failed", error: upsertErr.message },
    });
    return redirectTo(`/app/integrations/nuvemshop?error=${emOutra ? "loja_em_outra_empresa" : "db_upsert_failed"}`);
  }

  // Register the 8 webhooks. Best-effort: log failures but don't roll back.
  const subscriptions: Record<string, { id: number | null; error?: string }> = {};
  const baseUrl = env.NEXT_PUBLIC_APP_URL.replace(/\/$/, "");
  const client = new NuvemshopApiClient({ storeId, accessToken });
  for (const event of SUBSCRIBED_EVENTS) {
    const target = `${baseUrl}/api/v1/webhooks/nuvemshop/${eventToSlug(event)}`;
    try {
      const wh = await client.createWebhook(event, target);
      subscriptions[event] = { id: wh.id ?? null };
    } catch (err) {
      const msg = err instanceof Error ? err.message : "unknown_error";
      subscriptions[event] = { id: null, error: msg };
    }
  }

  await admin
    .from("tenant_integrations")
    .update({ webhook_subscriptions: subscriptions })
    .eq("organization_id", state.orgId)
    .eq("provider", "nuvemshop");

  // CARGA INICIAL DO CATÁLOGO. Sem ela, a loja recém-conectada só ganhava
  // material quando alguém editasse um produto — e o acervo do agente ficava
  // vazio enquanto a tela dizia "conectado". O worker trata este evento
  // listando a loja inteira, que é o único modo que `pedacosDeCatalogo` tem.
  const { error: backfillErr } = await admin.rpc("emit_event", {
    p_event_type: "nuvemshop.product_synced",
    p_entity_kind: "nuvemshop_integration",
    p_entity_id: null,
    p_payload: { catalogo_inteiro: true, store_id: storeId },
    p_metadata: { origem: "conexao" },
    p_organization_id: state.orgId,
  });
  if (backfillErr) {
    // Não derruba a conexão: ela está feita, e o catálogo pode ser
    // sincronizado depois. O que não pode é a falha passar em silêncio.
    console.error("[nuvemshop.callback] carga inicial não enfileirada", backfillErr.message);
  }

  await audit({
    actorUserId: state.userId,
    actorAuthSessionId: state.authSessionId,
    action: "nuvemshop.connected",
    organizationId: state.orgId,
    resourceType: "tenant_integration",
    resourceId: integration?.id,
    requestId: randomUUID(),
    metadata: {
      store_id: storeId,
      scopes,
      webhooks_registered: Object.entries(subscriptions)
        .filter(([, v]) => v.id !== null)
        .map(([k]) => k),
      webhooks_failed: Object.entries(subscriptions)
        .filter(([, v]) => v.id === null)
        .map(([k]) => k),
    },
  });

  return redirectTo(`/app/integrations/nuvemshop?ok=1`);
}
