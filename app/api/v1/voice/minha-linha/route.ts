/**
 * GET    /api/v1/voice/minha-linha — a linha de telefone de quem está logado.
 * PUT    /api/v1/voice/minha-linha — conecta (ou troca) o token da API4COM.
 * DELETE /api/v1/voice/minha-linha — desconecta.
 *
 * Fase 2 do plano de paridade com a 3C: cada pessoa liga pelo CRM com o próprio
 * token da API4COM e o Webphone dela (`lib/voice/api4com/linha.ts`). A linha é
 * sempre da pessoa da sessão: ninguém conecta nem lê a linha de outro, e o token
 * nunca volta na resposta.
 */
import { randomUUID } from "node:crypto";

import type { NextRequest } from "next/server";
import { z } from "zod";

import { fail, ok } from "@/lib/api/wrappers";
import { requireRole } from "@/lib/auth/require-role";
import { env } from "@/lib/env";
import { traduzir } from "@/lib/i18n/dicionario";
import { requireSupportWrite } from "@/lib/impersonate/support";
import { createAdminClient } from "@/lib/supabase/admin";
import { conectarLinha, desconectarLinha, resumoDaLinha, webhookDaLinha } from "@/lib/voice/api4com/linha";

export const dynamic = "force-dynamic";

const corpoSchema = z.object({ token: z.string().trim().min(20).max(200) });

const MENSAGEM_DE_CONECTAR = {
  token_recusado: "A API4COM recusou esse token. Gere um novo em Tokens de acesso, com validade Nunca expira, e cole aqui.",
  sem_ramal: "Esse usuário da API4COM ainda não tem ramal. Peça a quem administra a conta da API4COM para liberar o plano e tente de novo.",
  api4com: "Não deu para falar com a API4COM agora. Tente de novo em alguns segundos.",
  cifragem: "O servidor não conseguiu guardar o token. Avise quem administra a instalação.",
  banco: "O servidor não conseguiu guardar o token. Tente de novo.",
} as const;

export async function GET(): Promise<Response> {
  const requestId = randomUUID();
  const authz = await requireRole("viewer", { requestId, resource: "voice_user_lines" });
  if (!authz.ok) return authz.response;
  const linha = await resumoDaLinha(createAdminClient(), authz.org.orgId, authz.user.id);
  return ok(
    {
      linha,
      avisos_em_tempo_real_disponivel: webhookDaLinha(env.NEXT_PUBLIC_APP_URL, env.API4COM_WEBHOOK_SECRET, env.API4COM_GATEWAY) !== null,
    },
    { requestId },
  );
}

export async function PUT(req: NextRequest): Promise<Response> {
  const negado = await requireSupportWrite();
  if (negado) return negado;
  const requestId = randomUUID();
  const authz = await requireRole("agent", { requestId, resource: "voice_user_lines" });
  if (!authz.ok) return authz.response;
  const t = (texto: string) => traduzir(texto, authz.user.idioma);

  const parsed = corpoSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return fail("validation_failed", t("Cole o token inteiro, como a API4COM mostrou."), 422, { requestId });

  const r = await conectarLinha({
    admin: createAdminClient(),
    orgId: authz.org.orgId,
    userId: authz.user.id,
    token: parsed.data.token,
    webhook: webhookDaLinha(env.NEXT_PUBLIC_APP_URL, env.API4COM_WEBHOOK_SECRET, env.API4COM_GATEWAY),
  });
  if (!r.ok) {
    const status = r.motivo === "cifragem" || r.motivo === "banco" ? 500 : r.motivo === "api4com" ? 502 : 422;
    return fail(status === 422 ? "linha_recusada" : "internal_error", t(MENSAGEM_DE_CONECTAR[r.motivo]), status, {
      requestId,
      details: { motivo: r.motivo },
    });
  }
  return ok({ linha: r.linha }, { requestId });
}

export async function DELETE(): Promise<Response> {
  const negado = await requireSupportWrite();
  if (negado) return negado;
  const requestId = randomUUID();
  const authz = await requireRole("agent", { requestId, resource: "voice_user_lines" });
  if (!authz.ok) return authz.response;
  const apagada = await desconectarLinha({ admin: createAdminClient(), orgId: authz.org.orgId, userId: authz.user.id });
  return ok({ desconectada: apagada }, { requestId });
}
