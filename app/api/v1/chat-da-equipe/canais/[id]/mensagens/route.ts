import { requireSupportWrite } from "@/lib/impersonate/support";
/**
 * GET  /api/v1/chat-da-equipe/canais/[id]/mensagens — as mensagens do canal (sem
 *      as respostas), da mais antiga para a mais nova, com o resumo do fio de
 *      cada uma. `?antes=<data>` pagina para trás.
 * POST /api/v1/chat-da-equipe/canais/[id]/mensagens — manda mensagem no canal
 *      (`{ corpo }`) ou responde no fio (`{ corpo, resposta_a }`).
 *
 * Nautilus. Canal de outra empresa devolve 404, sem dizer que existe. A menção
 * a colega (`@[Nome](mencao:<id>)`) só vale para membro desta empresa, e quem
 * foi mencionado recebe o aviso no celular (o sino da tela vem da contagem).
 * Na conversa direta, a outra pessoa recebe o aviso de toda mensagem, e só as
 * duas podem ser mencionadas. A auditoria guarda canal e se foi resposta,
 * nunca o texto.
 */
import { randomUUID } from "node:crypto";
import { type NextRequest } from "next/server";

import { audit } from "@/lib/audit";
import { fail, ok } from "@/lib/api/wrappers";
import { requireRole } from "@/lib/auth/require-role";
import {
  MENSAGENS_POR_PAGINA,
  enderecoDoChat,
  mencionadosDoCorpo,
  mensagemEntradaSchema,
  outraPessoa,
  resumoDosFios,
  type MensagemDoChat,
} from "@/lib/chat-da-equipe/regras";
import { COLUNAS_DA_MENSAGEM, canalDaEmpresa, membrosDaEmpresa } from "@/lib/chat-da-equipe/servidor";
import { traduzir } from "@/lib/i18n/dicionario";
import { textoLegivelDeMencao } from "@/lib/notifications/mentions";
import { truncar } from "@/lib/notifications/push_payload";
import { enviarPushAoUsuario } from "@/lib/notifications/web_push";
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
        ...m,
        mencionados: m.mencionados ?? [],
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
  const t = (texto: string) => traduzir(texto, authz.user.idioma);
  const { id } = await params;

  const parsed = mensagemEntradaSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return fail("validation_failed", t("Dados inválidos."), 422, {
      requestId,
      details: parsed.error.flatten().fieldErrors as Record<string, unknown>,
    });
  }
  const { corpo } = parsed.data;
  const respostaA = parsed.data.resposta_a ?? null;
  const admin = createAdminClient();

  const canal = await canalDaEmpresa(admin, authz.org.orgId, id, authz.user.id);
  if (!canal) return fail("not_found", t("Canal não encontrado."), 404, { requestId });
  if (canal.arquivado_em) {
    return fail("state_conflict", t("Este canal está arquivado. Desarquive para conversar nele."), 409, {
      requestId,
    });
  }

  // A resposta vai no fio de uma mensagem DO CANAL, desta empresa e deste canal.
  // Resposta a resposta vira resposta no mesmo fio: um nível só.
  let fio: string | null = null;
  if (respostaA) {
    const { data: original } = await admin
      .from("team_chat_messages")
      .select("id, resposta_a")
      .eq("organization_id", authz.org.orgId)
      .eq("canal_id", id)
      .eq("id", respostaA)
      .maybeSingle();
    if (!original) return fail("not_found", t("Mensagem não encontrada."), 404, { requestId });
    const o = original as { id: string; resposta_a: string | null };
    fio = o.resposta_a ?? o.id;
  }

  // Na conversa direta só as duas pessoas podem ser citadas: o terceiro não
  // enxerga a conversa, e um aviso para ele abriria uma tela de 404.
  let membros: string[];
  try {
    membros =
      canal.tipo === "direta"
        ? [canal.pessoa_a, canal.pessoa_b].filter((p): p is string => !!p)
        : (await membrosDaEmpresa(admin, authz.org.orgId)).map((m) => m.user_id);
  } catch {
    return fail("internal_error", "Erro ao mandar a mensagem.", 500, { requestId });
  }
  const mencionados = mencionadosDoCorpo(corpo, membros, authz.user.id);
  const outra = outraPessoa(canal, authz.user.id);

  const { data, error } = await admin
    .from("team_chat_messages")
    .insert({
      organization_id: authz.org.orgId,
      canal_id: id,
      resposta_a: fio,
      autor_id: authz.user.id,
      autor_nome: authz.user.full_name ?? null,
      corpo,
      mencionados,
    })
    .select(COLUNAS_DA_MENSAGEM)
    .single();
  if (error || !data) return fail("internal_error", "Erro ao mandar a mensagem.", 500, { requestId });
  const mensagem = data as MensagemDoChat;

  // Quem escreve leu o canal até aqui: a própria mensagem não acende o menu.
  void admin
    .from("team_chat_reads")
    .upsert(
      {
        organization_id: authz.org.orgId,
        canal_id: id,
        user_id: authz.user.id,
        lido_ate: mensagem.created_at,
      },
      { onConflict: "canal_id,user_id" },
    )
    .then(() => undefined);

  void audit({
    action: "team_chat.message_posted",
    actorUserId: authz.user.id,
    organizationId: authz.org.orgId,
    resourceType: "team_chat_message",
    resourceId: mensagem.id,
    requestId,
    metadata: { canal_id: id, resposta: fio !== null, mencoes: mencionados.length, direta: canal.tipo === "direta" },
  });

  const avisados = [...new Set(outra ? [outra, ...mencionados] : mencionados)];
  if (avisados.length > 0) {
    const legivel = textoLegivelDeMencao(corpo);
    const autor = authz.user.full_name?.trim() || null;
    void Promise.all(
      avisados.map((userId) =>
        enviarPushAoUsuario(
          authz.org.orgId,
          userId,
          outra
            ? {
                title: autor ?? "Mensagem direta",
                body: truncar(legivel),
                // Na tela bloqueada sem prévia: só quem mandou.
                corpoSemPrevia: autor ? `Mensagem direta de ${autor}` : "Nova mensagem direta",
                tag: `equipe:${id}`,
                href: enderecoDoChat(id, fio),
              }
            : {
                title: `#${canal.nome}`,
                body: truncar(autor ? `${autor}: ${legivel}` : legivel),
                // Na tela bloqueada sem prévia: só que alguém citou a pessoa no canal.
                corpoSemPrevia: autor ? `${autor} mencionou você` : "Você foi mencionado",
                tag: `equipe:${id}`,
                href: enderecoDoChat(id, fio),
              },
        ).catch(() => undefined),
      ),
    );
  }

  return ok({ ...mensagem, respostas: 0, ultima_resposta_em: null }, { requestId, status: 201 });
}
