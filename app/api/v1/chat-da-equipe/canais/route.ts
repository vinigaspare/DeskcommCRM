import { requireSupportWrite } from "@/lib/impersonate/support";
/**
 * GET  /api/v1/chat-da-equipe/canais — os canais ativos da empresa, com as não
 *      lidas de quem pediu. `?arquivados=1` traz também os arquivados.
 * POST /api/v1/chat-da-equipe/canais — cria um canal (`{ nome, descricao? }`).
 *
 * Nautilus. As tabelas são server-only: o cliente de serviço só toca as linhas
 * da organização da sessão. A empresa que nunca teve canal ganha o `geral` na
 * primeira leitura.
 */
import { randomUUID } from "node:crypto";
import { type NextRequest } from "next/server";

import { audit } from "@/lib/audit";
import { fail, ok } from "@/lib/api/wrappers";
import { requireRole } from "@/lib/auth/require-role";
import { roleAtLeast } from "@/lib/auth/types";
import { MAX_CANAIS_ATIVOS, canalEntradaSchema, type CanalDoChat } from "@/lib/chat-da-equipe/regras";
import { COLUNAS_DO_CANAL, contagemDaPessoa, garantirCanalPadrao } from "@/lib/chat-da-equipe/servidor";
import { traduzir } from "@/lib/i18n/dicionario";
import { createAdminClient } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest): Promise<Response> {
  const requestId = randomUUID();
  const authz = await requireRole("agent", { requestId, resource: "team_chat" });
  if (!authz.ok) return authz.response;
  const admin = createAdminClient();
  const comArquivados = new URL(req.url).searchParams.get("arquivados") === "1";

  try {
    await garantirCanalPadrao(admin, authz.org.orgId, authz.user.id);
    const contagem = await contagemDaPessoa(admin, authz.org.orgId, authz.user.id);
    let arquivados: CanalDoChat[] = [];
    if (comArquivados) {
      const { data, error } = await admin
        .from("team_chat_channels")
        .select(COLUNAS_DO_CANAL)
        .eq("organization_id", authz.org.orgId)
        .eq("tipo", "canal")
        .not("arquivado_em", "is", null)
        .order("arquivado_em", { ascending: false })
        .limit(100);
      if (error) throw new Error(error.message);
      arquivados = (data ?? []) as CanalDoChat[];
    }
    return ok(
      {
        canais: contagem.canais,
        arquivados,
        total: contagem.total,
        gerencia: roleAtLeast(authz.org.role, "manager"),
      },
      { requestId },
    );
  } catch {
    return fail("internal_error", "Erro ao listar os canais.", 500, { requestId });
  }
}

export async function POST(req: NextRequest): Promise<Response> {
  const supportDenied = await requireSupportWrite();
  if (supportDenied) return supportDenied;

  const requestId = randomUUID();
  const authz = await requireRole("agent", { requestId, resource: "team_chat" });
  if (!authz.ok) return authz.response;
  const t = (texto: string) => traduzir(texto, authz.user.idioma);

  const parsed = canalEntradaSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return fail("validation_failed", t("Dados inválidos."), 422, {
      requestId,
      details: parsed.error.flatten().fieldErrors as Record<string, unknown>,
    });
  }
  const { nome, descricao } = parsed.data;
  const admin = createAdminClient();

  const { data: ativos, error: erroDeLeitura } = await admin
    .from("team_chat_channels")
    .select("id, nome")
    .eq("organization_id", authz.org.orgId)
    .eq("tipo", "canal")
    .is("arquivado_em", null);
  if (erroDeLeitura) return fail("internal_error", "Erro ao criar o canal.", 500, { requestId });
  const linhas = (ativos ?? []) as Array<{ id: string; nome: string }>;
  if (linhas.some((c) => c.nome === nome)) {
    return fail("state_conflict", t("Já existe um canal com esse nome."), 409, { requestId });
  }
  if (linhas.length >= MAX_CANAIS_ATIVOS) {
    return fail("validation_failed", t("A empresa já tem 30 canais. Arquive um antes de criar outro."), 422, {
      requestId,
    });
  }

  const { data, error } = await admin
    .from("team_chat_channels")
    .insert({ organization_id: authz.org.orgId, nome, descricao, criado_por: authz.user.id })
    .select(COLUNAS_DO_CANAL)
    .single();
  if (error || !data) {
    // Duas pessoas criando o mesmo nome ao mesmo tempo: o índice único decide.
    if (error?.code === "23505") {
      return fail("state_conflict", t("Já existe um canal com esse nome."), 409, { requestId });
    }
    return fail("internal_error", "Erro ao criar o canal.", 500, { requestId });
  }
  const canal = data as CanalDoChat;
  void audit({
    action: "team_chat.channel_created",
    actorUserId: authz.user.id,
    organizationId: authz.org.orgId,
    resourceType: "team_chat_channel",
    resourceId: canal.id,
    requestId,
    metadata: { nome },
  });
  return ok({ ...canal, nao_lidas: 0, mencoes: 0, com: null }, { requestId, status: 201 });
}
