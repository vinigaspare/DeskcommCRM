import { requireSupportWrite } from "@/lib/impersonate/support";
/**
 * PATCH  /api/v1/webhook-sources/[id] — atualiza campos (inclui is_active — switch da UI).
 * DELETE /api/v1/webhook-sources/[id] — remove a fonte.
 */
import { randomUUID } from "node:crypto";
import type { NextRequest } from "next/server";

import { ok, fail, noContent } from "@/lib/api/wrappers";
import { audit } from "@/lib/audit";
import { requireRole } from "@/lib/auth/require-role";
import { autoriaDaMudanca } from "@/lib/operacao/autoria";
import { updateWebhookSourceSchema } from "@/lib/schemas";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { opcaoSemAssinatura } from "@/lib/webhooks/assinatura-autorizacao";
import { encryptWebhookSecret } from "@/lib/webhooks/secrets";
import { empresaTemAcessoAPagina, FRASE_DA_RECUSA_DA_PAGINA } from "@/lib/plataformas-de-anuncio/meta/posse-da-pagina";
import { traduzir } from "@/lib/i18n/dicionario";

export const dynamic = "force-dynamic";

/**
 * A frase de cada opção que exige assinatura (#2316).
 *
 * Literal e no arquivo, e não montada com `opcao`: a chave do dicionário de i18n
 * é o TEXTO em português. Uma frase interpolada existiria só neste ponto do
 * código e a varredura de tradução não a veria — a tela em espanhol mostraria
 * português, e `i18n-espanhol-cobre-a-tela` só acusaria se alguém compusesse a
 * string em JSX.
 */
const FRASE_DA_OPCAO_SEM_ASSINATURA = {
  ai: "Configure a assinatura da fonte antes de autorizar IA. Para remover a assinatura, desligue primeiro a autorização de IA.",
  update_lead:
    "Configure a assinatura da fonte antes de deixar a integração atualizar o card. Para remover a assinatura, desligue primeiro a atualização pelo external_id.",
  reuse_lead:
    "Configure a assinatura da fonte antes de reaproveitar o card aberto do contato. Para remover a assinatura, desligue primeiro o reaproveitamento do card aberto.",
} as const;

interface RouteCtx {
  params: Promise<{ id: string }>;
}

export async function PATCH(req: NextRequest, ctx: RouteCtx): Promise<Response> {
  const supportDenied = await requireSupportWrite();
  if (supportDenied) return supportDenied;

  const requestId = randomUUID();
  const { id } = await ctx.params;
  const authz = await requireRole("manager", { requestId, resource: "webhook_sources" });
  if (!authz.ok) return authz.response;
  const t = (texto: string) => traduzir(texto, authz.user.idioma);
  const { user, org: activeOrg } = authz;

  let raw: unknown = {};
  try {
    raw = await req.json();
  } catch {
    raw = {};
  }
  const parsed = updateWebhookSourceSchema.safeParse(raw);
  if (!parsed.success) {
    return fail("invalid_request", t("Dados inválidos."), 400, {
      requestId,
      details: parsed.error.flatten(),
    });
  }

  const supabase = await createClient();
  const { data: existing, error: fetchErr } = await supabase
    .from("webhook_sources")
    .select("id, authorize_ai_on_capture, update_existing_lead_on_capture, reuse_open_lead_on_capture, secret_encrypted, meta_page_id")
    .eq("id", id)
    .eq("organization_id", activeOrg.orgId)
    .maybeSingle();
  if (fetchErr) return fail("internal_error", fetchErr.message, 500, { requestId });
  if (!existing) return fail("not_found", t("Fonte não encontrada."), 404, { requestId });

  // As opções que dependem de prova de origem (#2316, #3101) recusam pelo mesmo
  // lugar — e cada uma com a própria frase: uma mensagem só para todas faria
  // quem ligou a atualização de card ler "autorizar IA" e procurar o problema
  // na tela errada.
  const opcaoQuePedeAssinatura = opcaoSemAssinatura(existing, parsed.data);
  if (opcaoQuePedeAssinatura) {
    return fail(
      "signature_required",
      t(FRASE_DA_OPCAO_SEM_ASSINATURA[opcaoQuePedeAssinatura]),
      422,
      { requestId },
    );
  }

  // A página do Facebook do Lead Ads (Nautilus, 9919). Desligar (nulo) é da
  // tela; LIGAR uma página nova só o servidor faz (gatilho da 9956), depois de
  // provar com a conexão da Meta desta empresa que ela administra a página. A
  // página que já estava ligada fica como está.
  const paginaNova =
    parsed.data.meta_page_id && parsed.data.meta_page_id !== (existing as unknown as { meta_page_id?: string | null }).meta_page_id
      ? parsed.data.meta_page_id
      : null;
  if (paginaNova) {
    const admin = createAdminClient();
    const { data: emOutra, error: erroOutra } = await admin
      .from("webhook_sources")
      .select("id")
      .eq("meta_page_id", paginaNova)
      .neq("organization_id", activeOrg.orgId)
      .limit(1);
    if (erroOutra) return fail("internal_error", erroOutra.message, 500, { requestId });
    if ((emOutra ?? []).length > 0) {
      return fail(
        "state_conflict",
        t("Esta página do Facebook já está ligada a outra empresa nesta instalação. Quem administra a instalação resolve."),
        409,
        { requestId },
      );
    }
    const posse = await empresaTemAcessoAPagina(admin, activeOrg.orgId, paginaNova);
    if (!posse.ok) {
      return fail(
        posse.motivo === "meta_nao_respondeu" ? "upstream_unavailable" : "page_not_accessible",
        t(FRASE_DA_RECUSA_DA_PAGINA[posse.motivo]),
        posse.motivo === "meta_nao_respondeu" ? 503 : 422,
        { requestId },
      );
    }
  }

  // secret plaintext do input vira secret_encrypted (migration 0041); a coluna
  // em claro não existe mais. `secret: null` remove o segredo da fonte.
  const { secret: patchedSecret, ...restPatch } = parsed.data;
  // A autoria vai junto de TODA escrita, pelo mesmo helper que o agente usa: a
  // tela precisa distinguir o que ela mesma mudou do que o assistente mudou, e
  // duas contas de "quem mexeu" divergiriam no primeiro ajuste (migration 0101).
  // A página nova vai pelo servidor, logo abaixo; nula ou igual, vai junto.
  const camposDaSessao: Record<string, unknown> = { ...restPatch };
  if (paginaNova) delete camposDaSessao.meta_page_id;
  const patch: Record<string, unknown> = {
    ...camposDaSessao,
    updated_at: new Date().toISOString(),
    ...autoriaDaMudanca({ type: "user", id: user.id, role: activeOrg.role }),
  };
  if (patchedSecret !== undefined) {
    if (patchedSecret === null) {
      patch.secret_encrypted = null;
    } else {
      const enc = await encryptWebhookSecret(createAdminClient(), patchedSecret);
      if (enc === null) {
        return fail(
          "encryption_unavailable",
          t("Não foi possível guardar o segredo com segurança: a chave de cifra desta instalação não está ativa. Quem administra o servidor resolve rodando o update.sh, que gera e ativa a chave."),
          422,
          { requestId },
        );
      }
      patch.secret_encrypted = enc;
    }
  }

  const { data: atualizada, error: erroDaSessao } = await supabase
    .from("webhook_sources")
    .update(patch)
    .eq("id", id)
    .eq("organization_id", activeOrg.orgId)
    .select("*")
    .single();
  let updated = atualizada;
  let updErr = erroDaSessao;
  if (!updErr && paginaNova) {
    const pagina: Record<string, unknown> = { meta_page_id: paginaNova };
    const ligada = await createAdminClient()
      .from("webhook_sources")
      .update(pagina)
      .eq("id", id)
      .eq("organization_id", activeOrg.orgId)
      .select("*")
      .single();
    updated = ligada.data;
    updErr = ligada.error;
  }
  if (updErr || !updated) {
    if (!updErr) return fail("internal_error", t("Fonte não encontrada."), 500, { requestId });
    // A página do Facebook só pode apontar para uma fonte (índice único da 9919).
    if (updErr.code === "23505" && "meta_page_id" in restPatch)
      return fail("state_conflict", t("Esta página do Facebook já está ligada a outra fonte."), 409, { requestId });
    return fail("internal_error", updErr.message, 500, { requestId });
  }

  void audit({
    action: "webhook.source_updated",
    actorUserId: user.id,
    organizationId: activeOrg.orgId,
    resourceType: "webhook_source",
    resourceId: id,
    requestId,
    // Nunca gravar o valor do secret no audit log — só o fato da troca.
    metadata: { ...restPatch, ...(patchedSecret !== undefined ? { secret_changed: true } : {}) },
  });

  const { secret_encrypted: encAfter, ...updatedPublic } = updated as Record<string, unknown>;
  return ok({ ...updatedPublic, has_secret: encAfter !== null }, { requestId });
}

export async function DELETE(_req: NextRequest, ctx: RouteCtx): Promise<Response> {
  const supportDenied = await requireSupportWrite();
  if (supportDenied) return supportDenied;

  const requestId = randomUUID();
  const { id } = await ctx.params;
  const authz = await requireRole("manager", { requestId, resource: "webhook_sources" });
  if (!authz.ok) return authz.response;
  const t = (texto: string) => traduzir(texto, authz.user.idioma);
  const { user, org: activeOrg } = authz;

  const supabase = await createClient();
  const { data: existing, error: fetchErr } = await supabase
    .from("webhook_sources")
    .select("id")
    .eq("id", id)
    .eq("organization_id", activeOrg.orgId)
    .maybeSingle();
  if (fetchErr) return fail("internal_error", fetchErr.message, 500, { requestId });
  if (!existing) return fail("not_found", t("Fonte não encontrada."), 404, { requestId });

  const { error: delErr } = await supabase.from("webhook_sources").delete().eq("id", id);
  if (delErr) return fail("internal_error", delErr.message, 500, { requestId });

  void audit({
    action: "webhook.source_deleted",
    actorUserId: user.id,
    organizationId: activeOrg.orgId,
    resourceType: "webhook_source",
    resourceId: id,
    requestId,
  });

  return noContent(requestId);
}
