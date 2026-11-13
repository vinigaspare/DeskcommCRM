/**
 * GET   /api/v1/settings/recuperacao — a recuperação de negócio perdido (Nautilus 6.3).
 * PATCH /api/v1/settings/recuperacao — grava (manager+).
 *
 * A porta de `organizations.settings.recuperacao`: sem ela a recuperação só
 * ligava por SQL. Mesma forma de `settings/assinatura`: merge NÃO destrutivo do
 * jsonb, preservando as outras chaves, e leitura que falhou PARA a gravação
 * (tratá-la como `{}` regravaria o settings inteiro só com esta chave).
 *
 * O GET devolve também os domínios de e-mail VERIFICADOS da empresa, porque a
 * tela precisa deles para o remetente e `email_dominios` só é legível pela
 * service role. O PATCH recusa (422) um `dominio_id` que não é da empresa ou
 * ainda não foi verificado: gravar um remetente que o envio vai recusar
 * deixaria a tela dizendo "salvo" para um passo que nunca sai.
 */
import { randomUUID } from "node:crypto";

import type { NextRequest } from "next/server";

import { fail, ok } from "@/lib/api/wrappers";
import { audit } from "@/lib/audit";
import { requireRole } from "@/lib/auth/require-role";
import { dominioVerificado, listarDominios } from "@/lib/email-marketing/dominios";
import { traduzir } from "@/lib/i18n/dicionario";
import { requireSupportWrite } from "@/lib/impersonate/support";
import { configDaRecuperacao, recuperacaoSchema } from "@/lib/recuperacao/config";
import { createAdminClient } from "@/lib/supabase/admin";
import { mesclarSettingsDaOrganizacao } from "@/lib/organizacoes/settings";

export const dynamic = "force-dynamic";

async function lerSettings(orgId: string) {
  const { data, error } = await createAdminClient()
    .from("organizations")
    .select("settings")
    .eq("id", orgId)
    .maybeSingle();
  if (error) return { error };
  return { settings: ((data as { settings?: Record<string, unknown> } | null)?.settings ?? {}) as Record<string, unknown> };
}

export async function GET(): Promise<Response> {
  const requestId = randomUUID();
  const authz = await requireRole("viewer", { requestId, resource: "lead_recovery" });
  if (!authz.ok) return authz.response;

  const lido = await lerSettings(authz.org.orgId);
  if ("error" in lido) return fail("internal_error", lido.error?.message ?? "", 500, { requestId });

  let dominios: { id: string; dominio: string }[];
  try {
    dominios = (await listarDominios(createAdminClient(), authz.org.orgId))
      .filter((d) => d.status === "verified")
      .map((d) => ({ id: d.id, dominio: d.dominio }));
  } catch (e) {
    return fail("internal_error", e instanceof Error ? e.message : "", 500, { requestId });
  }

  return ok({ config: configDaRecuperacao(lido.settings), dominios_verificados: dominios }, { requestId });
}

export async function PATCH(req: NextRequest): Promise<Response> {
  const negado = await requireSupportWrite();
  if (negado) return negado;

  const requestId = randomUUID();
  const authz = await requireRole("manager", { requestId, resource: "lead_recovery" });
  if (!authz.ok) return authz.response;
  const t = (texto: string) => traduzir(texto, authz.user.idioma);

  const parsed = recuperacaoSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return fail("validation_failed", t("Dados inválidos."), 422, {
      requestId,
      details: parsed.error.flatten() as unknown as Record<string, unknown>,
    });
  }
  const nova = parsed.data;

  // O domínio vem do corpo, então é conferido contra a organização da SESSÃO.
  const dominioId = nova.email.dominio_id;
  if (dominioId && !(await dominioVerificado(createAdminClient(), authz.org.orgId, dominioId))) {
    return fail(
      "validation_failed",
      t("Escolha um domínio de e-mail verificado da sua empresa."),
      422,
      { requestId, details: { email: ["dominio_nao_verificado"] } },
    );
  }

  const lido = await lerSettings(authz.org.orgId);
  if ("error" in lido) return fail("internal_error", lido.error?.message ?? "", 500, { requestId });

  // Cliente admin: a RLS de `organizations` só deixa platform admin escrever.
  const { error } = await mesclarSettingsDaOrganizacao(createAdminClient(), authz.org.orgId, { recuperacao: nova });
  if (error) return fail("internal_error", error.message, 500, { requestId });

  void audit({
    action: "settings.recuperacao_updated",
    actorUserId: authz.user.id,
    organizationId: authz.org.orgId,
    resourceType: "organization",
    resourceId: authz.org.orgId,
    requestId,
    // Só a forma: o texto das mensagens não entra na auditoria.
    metadata: {
      ligada: nova.ligada,
      dias: nova.passos.map((p) => p.dia),
      canais: nova.passos.map((p) => p.canal),
      com_remetente_de_email: dominioId !== null,
    },
  });

  return ok(nova, { requestId });
}
