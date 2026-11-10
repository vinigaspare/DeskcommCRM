import { requireSupportWrite } from "@/lib/impersonate/support";
/**
 * GET    /api/v1/canal-email — a caixa de e-mail conectada, se houver (Nautilus).
 * POST   /api/v1/canal-email — conecta (ou reconecta) a caixa (manager+).
 * DELETE /api/v1/canal-email — desconecta: a sessão é arquivada (manager+).
 *
 * Conectar TESTA as duas pontas antes de gravar (`testarCaixa`): IMAP para ler
 * e SMTP para responder. A senha de app é cifrada e nunca volta para a tela. A
 * leitura começa do que chegar depois da conexão, sem importar a caixa antiga.
 * Como todo canal, nasce com a IA fechada (`metadataInicialDoCanal`).
 */
import { randomUUID } from "node:crypto";
import { type NextRequest } from "next/server";

import { metadataInicialDoCanal } from "@/lib/ai/elegibilidade/pre-go-live";
import { audit } from "@/lib/audit";
import { fail, ok } from "@/lib/api/wrappers";
import { requireRole } from "@/lib/auth/require-role";
import { CHANNEL_PROVIDER_EMAIL } from "@/lib/channels/capabilities";
import { fecharAvisoDePausaDoCanalArquivado } from "@/lib/channels/central-de-pausa";
import {
  conexaoSchema,
  fraseDaRecusaDosServidores,
  lerConfigDaCaixa,
  MODELOS_DE_CAIXA,
  testarCaixa,
} from "@/lib/channels/email/caixa";
import { lerLimiteEstourado } from "@/lib/cobranca/limites";
import { traduzir } from "@/lib/i18n/dicionario";
import { createAdminClient } from "@/lib/supabase/admin";
import { encryptWebhookSecret } from "@/lib/webhooks/secrets";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

async function caixaDaEmpresa(orgId: string) {
  const { data } = await createAdminClient()
    .from("channel_sessions")
    .select("id, email_address, metadata, status")
    .eq("organization_id", orgId)
    .eq("provider", CHANNEL_PROVIDER_EMAIL)
    .is("archived_at", null)
    .limit(1)
    .maybeSingle();
  return data as { id: string; email_address: string; metadata: Record<string, unknown> | null; status: string } | null;
}

function semSegredo(c: NonNullable<Awaited<ReturnType<typeof caixaDaEmpresa>>>) {
  const config = lerConfigDaCaixa(c.metadata);
  return {
    id: c.id,
    endereco: c.email_address,
    nome: config?.nome ?? null,
    imapHost: config?.imapHost ?? null,
    smtpHost: config?.smtpHost ?? null,
    ultimaLeitura: config?.ultimaLeitura ?? null,
    erro: config?.erro ?? null,
    status: c.status,
  };
}

export async function GET(): Promise<Response> {
  const requestId = randomUUID();
  const authz = await requireRole("manager", { requestId, resource: "email_channel" });
  if (!authz.ok) return authz.response;
  const caixa = await caixaDaEmpresa(authz.org.orgId);
  return ok({ caixa: caixa ? semSegredo(caixa) : null, modelos: MODELOS_DE_CAIXA }, { requestId });
}

export async function POST(req: NextRequest): Promise<Response> {
  const supportDenied = await requireSupportWrite();
  if (supportDenied) return supportDenied;
  const requestId = randomUUID();
  const authz = await requireRole("manager", { requestId, resource: "email_channel" });
  if (!authz.ok) return authz.response;
  const t = (texto: string) => traduzir(texto, authz.user.idioma);

  const parsed = conexaoSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    const porta = parsed.error.issues.find((i) => i.path[0] === "imapPort" || i.path[0] === "smtpPort");
    if (porta) {
      const codigo = porta.path[0] === "imapPort" ? "porta_imap_fora_das_usuais" : "porta_smtp_fora_das_usuais";
      return fail("validation_failed", t(fraseDaRecusaDosServidores(codigo)), 422, { requestId });
    }
    return fail("validation_failed", t("Dados inválidos."), 422, { requestId });
  }
  const d = parsed.data;

  const teste = await testarCaixa(d);
  if (!teste.ok && teste.etapa === "servidor") {
    // Recusado ANTES de abrir conexão: a frase diz o que trocar, e nada do
    // servidor escolhido volta na resposta.
    return fail("email_servidor_recusado", t(teste.erro), 422, { requestId });
  }
  if (!teste.ok) {
    return fail(
      teste.etapa === "imap" ? "email_imap_failed" : "email_smtp_failed",
      `${teste.etapa === "imap" ? t("Não consegui entrar na caixa para ler (IMAP).") : t("Não consegui autenticar para enviar (SMTP).")} ${teste.erro}`,
      422,
      { requestId },
    );
  }

  const admin = createAdminClient();
  const senha = await encryptWebhookSecret(admin, d.senha);
  if (!senha) return fail("internal_error", t("Cifra indisponível."), 500, { requestId });
  const email = {
    nome: d.nome,
    usuario: d.usuario || d.endereco,
    imapHost: d.imapHost,
    imapPort: d.imapPort,
    smtpHost: d.smtpHost,
    smtpPort: d.smtpPort,
    ultimaUid: teste.uidNext - 1,
    uidValidity: teste.uidValidity,
    erro: null,
  };

  const existente = await caixaDaEmpresa(authz.org.orgId);
  let id: string;
  if (existente) {
    const { error } = await admin
      .from("channel_sessions")
      .update({
        email_address: d.endereco,
        email_password_encrypted: senha,
        display_name: d.endereco,
        status: "WORKING",
        status_reason: null,
        metadata: { ...(existente.metadata ?? {}), email },
      })
      .eq("organization_id", authz.org.orgId)
      .eq("id", existente.id);
    if (error) return fail("internal_error", error.message, 500, { requestId });
    id = existente.id;
  } else {
    const segredo = await encryptWebhookSecret(admin, randomUUID());
    if (!segredo) return fail("internal_error", t("Cifra indisponível."), 500, { requestId });
    const { data, error } = await admin
      .from("channel_sessions")
      .insert({
        organization_id: authz.org.orgId,
        provider: CHANNEL_PROVIDER_EMAIL,
        email_address: d.endereco,
        email_password_encrypted: senha,
        display_name: d.endereco,
        status: "WORKING",
        webhook_secret_encrypted: segredo,
        metadata: { ...metadataInicialDoCanal(), email },
        created_by: authz.user.id,
      })
      .select("id")
      .single();
    if (lerLimiteEstourado(error)) {
      return fail("plan_limit", t("O plano da empresa não tem vaga para mais um canal."), 422, { requestId });
    }
    if (error || !data) return fail("internal_error", error?.message ?? "insert_failed", 500, { requestId });
    id = (data as { id: string }).id;
  }

  void audit({
    action: "email_channel.connected",
    actorUserId: authz.user.id,
    organizationId: authz.org.orgId,
    resourceType: "channel_session",
    resourceId: id,
    requestId,
    metadata: { imap_host: d.imapHost, smtp_host: d.smtpHost },
  });
  const atual = await caixaDaEmpresa(authz.org.orgId);
  return ok({ caixa: atual ? semSegredo(atual) : null }, { requestId, status: existente ? 200 : 201 });
}

export async function DELETE(): Promise<Response> {
  const supportDenied = await requireSupportWrite();
  if (supportDenied) return supportDenied;
  const requestId = randomUUID();
  const authz = await requireRole("manager", { requestId, resource: "email_channel" });
  if (!authz.ok) return authz.response;
  const caixa = await caixaDaEmpresa(authz.org.orgId);
  if (!caixa) return ok({ caixa: null }, { requestId });
  const admin = createAdminClient();
  const { error } = await admin
    .from("channel_sessions")
    .update({ archived_at: new Date().toISOString(), status: "STOPPED", email_password_encrypted: null })
    .eq("organization_id", authz.org.orgId)
    .eq("id", caixa.id);
  if (error) return fail("internal_error", error.message, 500, { requestId });
  // Caixa pausada e depois desconectada não deixa o aviso de pausa aberto (#2389).
  await fecharAvisoDePausaDoCanalArquivado(admin, { id: caixa.id, organization_id: authz.org.orgId });
  void audit({
    action: "email_channel.disconnected",
    actorUserId: authz.user.id,
    organizationId: authz.org.orgId,
    resourceType: "channel_session",
    resourceId: caixa.id,
    requestId,
  });
  return ok({ caixa: null }, { requestId });
}
