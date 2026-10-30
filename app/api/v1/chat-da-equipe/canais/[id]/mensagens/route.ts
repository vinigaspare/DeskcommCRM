import { requireSupportWrite } from "@/lib/impersonate/support";
/**
 * GET  /api/v1/chat-da-equipe/canais/[id]/mensagens — as mensagens do canal (sem
 *      as respostas), da mais antiga para a mais nova, com o resumo do fio de
 *      cada uma. `?antes=<data>` pagina para trás.
 * POST /api/v1/chat-da-equipe/canais/[id]/mensagens — manda mensagem no canal
 *      (`{ corpo }`) ou responde no fio (`{ corpo, resposta_a }`).
 *
 * Nautilus. Canal de outra empresa devolve 404, sem dizer que existe. A regra
 * de quem pode escrever, de menção e de aviso mora em `publicarMensagem`
 * (`lib/chat-da-equipe/publicar.ts`), a mesma da rota de anexos.
 */
import { randomUUID } from "node:crypto";
import { type NextRequest } from "next/server";

import { fail, ok } from "@/lib/api/wrappers";
import { requireRole } from "@/lib/auth/require-role";
import {
  MENSAGENS_POR_PAGINA,
  mensagemEntradaSchema,
  mensagemParaTela,
  resumoDosFios,
  type MensagemDoChat,
} from "@/lib/chat-da-equipe/regras";
import { publicarMensagem } from "@/lib/chat-da-equipe/publicar";
import { COLUNAS_DA_MENSAGEM, canalDaEmpresa } from "@/lib/chat-da-equipe/servidor";
import { traduzir } from "@/lib/i18n/dicionario";
import { createAdminClient } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";

interface RouteParams {
  params: Promise<{ id: string }>;
}

export async function GET(req: NextRequest, { params }: RouteParams): Promise<Response> {
  const requestId = randomUUID();
  const authz = await requireRole("agent", { requestId, resource: "team_chat" });
  if (!authz.ok) return authz.response;
  const { id } = await params;
  const admin = createAdminClient();

  const canal = await canalDaEmpresa(admin, authz.org.orgId, id, authz.user.id);
  if (!canal) return fail("not_found", traduzir("Canal não encontrado.", authz.user.idioma), 404, { requestId });

  const antes = new URL(req.url).searchParams.get("antes");
  let consulta = admin
    .from("team_chat_messages")
    .select(COLUNAS_DA_MENSAGEM)
    .eq("organization_id", authz.org.orgId)
    .eq("canal_id", id)
    .is("resposta_a", null)
    .order("created_at", { ascending: false })
    .limit(MENSAGENS_POR_PAGINA + 1);
  if (antes && !Number.isNaN(Date.parse(antes))) consulta = consulta.lt("created_at", antes);
  const { data, error } = await consulta;
  if (error) return fail("internal_error", "Erro ao listar as mensagens.", 500, { requestId });

  const linhas = (data ?? []) as MensagemDoChat[];
  const temMais = linhas.length > MENSAGENS_POR_PAGINA;
  const pagina = linhas.slice(0, MENSAGENS_POR_PAGINA).reverse();

  let fios = new Map<string, { respostas: number; ultima_resposta_em: string | null }>();
  if (pagina.length > 0) {
    const { data: respostas, error: erroDasRespostas } = await admin
      .from("team_chat_messages")
      .select("resposta_a, created_at")
      .eq("organization_id", authz.org.orgId)
      .in(
        "resposta_a",
        pagina.map((m) => m.id),
      );
    if (erroDasRespostas) return fail("internal_error", "Erro ao listar as mensagens.", 500, { requestId });
    fios = resumoDosFios((respostas ?? []) as Array<{ resposta_a: string | null; created_at: string }>);
  }

  return ok(
    {
      canal,
      mensagens: pagina.map((m) => ({
        ...mensagemParaTela(m),
        ...(fios.get(m.id) ?? { respostas: 0, ultima_resposta_em: null }),
      })),
      tem_mais: temMais,
    },
    { requestId },
  );
}

export async function POST(req: NextRequest, { params }: RouteParams): Promise<Response> {
  const supportDenied = await requireSupportWrite();
  if (supportDenied) return supportDenied;

  const requestId = randomUUID();
  const authz = await requireRole("agent", { requestId, resource: "team_chat" });
  if (!authz.ok) return authz.response;
  const { id } = await params;

  const parsed = mensagemEntradaSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return fail("validation_failed", traduzir("Dados inválidos.", authz.user.idioma), 422, {
      requestId,
      details: parsed.error.flatten().fieldErrors as Record<string, unknown>,
    });
  }

  const r = await publicarMensagem(
    createAdminClient(),
    { orgId: authz.org.orgId, userId: authz.user.id, nome: authz.user.full_name ?? null, idioma: authz.user.idioma },
    { canalId: id, corpo: parsed.data.corpo, respostaA: parsed.data.resposta_a ?? null, requestId },
  );
  if ("recusa" in r) return r.recusa;
  return ok({ ...mensagemParaTela(r.mensagem), respostas: 0, ultima_resposta_em: null }, { requestId, status: 201 });
}
