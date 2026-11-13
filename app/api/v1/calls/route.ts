/**
 * POST /api/v1/calls
 *
 * Cria a linha em voice_calls (provider='sip') como 'ringing' e origina via
 * ARI. O worker voice-agent (StasisStart, args[0] === "outbound") acha essa
 * linha pelo asterisk_channel_id e segue o fluxo dele.
 *
 * `voice_calls` é compartilhada com o canal de chamada por WhatsApp (WaCalls,
 * #628/#697) — ver migration 0348. `provider` discrimina as duas origens;
 * o vocabulário de `status` (starting/ringing/connected/ended) é do binário
 * WaCalls upstream, reaproveitado aqui em vez de estender o CHECK. A rota GET
 * traduz isso pra um `status` mais rico na resposta (ver mapStatusParaApi).
 *
 * O endpoint do trunk vem de `voip_trunk_settings` (Configurações > Trunk
 * SIP, migration 0349) — um trunk por organização, cadastrado numa tela em
 * vez de fixo em env. `VOIP_TRUNK_ENDPOINT` continua como fallback pra quem
 * ainda não migrou pra tela (compatibilidade, não fica pra sempre); quem
 * cadastrou o tronco e o desligou não liga pelo global.
 *
 * "mode: human" fica pra quando o atendente quer discar direto (a IA não
 * entra na ponte de áudio) — mesmo endpoint, o worker decide com base nesse
 * campo. A ponte WebRTC pro navegador do atendente não está implementada
 * neste esqueleto.
 */
import { requireSupportWrite } from "@/lib/impersonate/support";
import { randomUUID } from "node:crypto";
import type { NextRequest } from "next/server";

import { ok, fail } from "@/lib/api/wrappers";
import { ApiError } from "@/lib/api/types";
import { audit } from "@/lib/audit";
import { requireRole } from "@/lib/auth/require-role";
import { createCallSchema, listCallsQuerySchema } from "@/lib/schemas/calls";
import { validateRequest } from "@/lib/schemas/_validate";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { originateCall } from "@/lib/voip/ariClient";
import { idsDeContatosPessoais } from "@/app/api/v1/conversations/_handler";
import { MENSAGEM_DE_NAO_LIGAR, recusouLigacao } from "@/lib/voice/ligacao-ia/pode-ligar";
import { troncoDaOrganizacao } from "@/lib/voip/discagem";
import {
  RECUSA_NUMERO_EXCLUIDO,
  fichaPrincipal,
  fichasDoNumero,
  numeroNaListaDeExclusao,
  recusaDasFichas,
} from "@/lib/voice/recusa-pelo-numero";
import { lerMetadadoDaLigacaoIa } from "@/lib/voice/ligacao-ia/missao";
import { END_REASON_IA_RECUSADA } from "@/lib/voice/ligacao-ia/discar";
import { lerApi4comDaLigacao } from "@/lib/voice/api4com/aviso";
import { enderecoDaGravacao } from "@/lib/voice/api4com/cliente";
import { lerLigacaoHumana } from "@/lib/voice/api4com/vocabulario";
import { lerGravacaoNoCrm, lerTranscricao } from "@/lib/voice/transcricao/transcrever";

export const dynamic = "force-dynamic";

const LIST_COLS =
  "id, provider, direction, status, end_reason, peer_phone, handled_by, started_at, answered_at, ended_at, duration_ms, transcript, metadata, contact:contacts(id, name, display_name)";

/**
 * Traduz o vocabulário compartilhado (status do binário WaCalls upstream +
 * end_reason livre) pro vocabulário rico que a tela de chamadas SIP sempre
 * teve (`ringing`/`in_progress`/`completed`/`no_answer`/`busy`/`failed`/`canceled`)
 * — feito aqui, não no banco, porque o CHECK de `status` em `voice_calls` é
 * vocabulário de terceiro (não é nosso pra estender).
 *
 * Exportada para o teste provar o mapeamento da recusada de bloqueado.
 */
export function mapStatusParaApi(status: string, endReason: string | null): string {
  if (status === "connected") return "in_progress";
  // NAUTILUS (6.6): a ligação da IA esperando o horário na fila.
  if (status === "starting") return "queued";
  if (status !== "ended") return "ringing"; // starting|ringing
  switch (endReason) {
    case "timeout":
      return "no_answer";
    case "busy":
      return "busy";
    case "failed":
      return "failed";
    case "cancelled":
      return "canceled";
    // Bloqueado na ligação é recusado — a recusada (contato
    // "privado") cai em "Cancelada", o rótulo existente mais próximo de
    // recusa, sem inventar vocabulário novo e sem expor `end_reason`.
    // SABOTAGEM: remover este case = recusada volta a "completed" (vermelho).
    case "contact_blocked":
      return "canceled";
    // A ligação da IA que a regra recusou na hora de discar (pediu para sair
    // enquanto esperava, tronco desligado). O motivo vai em `ligacao_ia`.
    case END_REASON_IA_RECUSADA:
      return "canceled";
    default:
      return "completed";
  }
}

/**
 * GET /api/v1/calls — lista as ligações da org ativa, mais recente primeiro: as
 * de telefone (SIP: IA e "Eu ligo") e, desde a transcrição das ligações, as do
 * WhatsApp (WaCalls), para o histórico, o áudio e o texto ficarem num lugar só.
 * O painel ao vivo da ligação pelo WhatsApp segue em `app/api/v1/voice/calls/*`.
 */
export async function GET(req: NextRequest): Promise<Response> {
  const requestId = randomUUID();
  const authz = await requireRole("manager", { requestId, resource: "voice_calls" });
  if (!authz.ok) return authz.response;
  const { org: activeOrg } = authz;

  const params = Object.fromEntries(new URL(req.url).searchParams.entries());
  const parsed = listCallsQuerySchema.safeParse(params);
  if (!parsed.success) {
    return fail("validation_failed", "Query inválida.", 422, { requestId, details: parsed.error.flatten() });
  }
  const q = parsed.data;

  const supabase = await createClient();
  let query = supabase
    .from("voice_calls")
    .select(LIST_COLS)
    .eq("organization_id", activeOrg.orgId)
    // A ligação pelo WhatsApp entra também: o histórico é de todas as ligações.
    .in("provider", ["sip", "wacalls"])
    .order("started_at", { ascending: false })
    .limit(q.limit);

  // Chamada de pessoal fica ESCONDIDA (spec 21, etapa 14): some do histórico e
  // só volta ao desmarcar. A de bloqueado continua aparecendo como recusada
  // (`contact_blocked` → `canceled` em `mapStatusParaApi`) — por isso o filtro
  // é só de pessoal, pela mesma primitiva de ids da lista do inbox.
  const pessoais = await idsDeContatosPessoais(supabase, activeOrg.orgId);
  if (pessoais.length > 0) {
    query = query.not("contact_id", "in", `(${pessoais.join(",")})`);
  }

  if (q.direction) query = query.eq("direction", q.direction);

  const { data, error } = await query;
  if (error) return fail("internal_error", error.message, 500, { requestId });

  const rows = (data ?? []).map((row) => {
    const apiStatus = mapStatusParaApi(row.status, row.end_reason);
    return {
      id: row.id,
      direction: row.direction,
      status: apiStatus,
      // peer_phone é sempre o número do cliente — a UI só lê o campo que
      // bate com a direção (counterpartNumber em app/app/calls/_client.tsx),
      // então os dois recebem o mesmo valor.
      from_number: row.peer_phone,
      to_number: row.peer_phone,
      handled_by: row.handled_by,
      started_at: row.started_at,
      answered_at: row.answered_at,
      ended_at: row.ended_at,
      duration_seconds: row.duration_ms != null ? Math.round(row.duration_ms / 1000) : null,
      transcript: row.transcript,
      // A tela já esperava o contato (identificador de ligações) e a rota nunca o
      // devolvia: a coluna "Quem é" mostrava sempre o número.
      contact: (row as { contact?: unknown }).contact ?? null,
      ligacao_ia: (() => {
        const m = lerMetadadoDaLigacaoIa(row.metadata);
        // A nota da conversa vem da ElevenLabs (6.6, parte 3), quando houve conversa.
        const avaliacao = ((row.metadata as { elevenlabs?: { avaliacao?: unknown } } | null)?.elevenlabs?.avaliacao ?? null) as
          | { nota: number | null; ponto_forte: string | null; ponto_fraco: string | null }
          | null;
        return m ? { motivo: m.motivo, resultado: m.resultado, resumo: m.resumo, motivo_da_recusa: m.motivo_da_recusa, avaliacao } : null;
      })(),
      // A ligação que uma pessoa fez pelo CRM (Fase 2 da paridade com a 3C): o
      // que ela marcou e se há gravação. O endereço da gravação não sai daqui;
      // o áudio vem por `/api/v1/calls/[id]/gravacao`.
      ligacao_humana: (() => {
        const m = lerLigacaoHumana(row.metadata);
        return m
          ? { resultado: m.resultado ?? null, anotacao: m.anotacao ?? null, recusa: m.recusa ?? null, sem_retorno: m.sem_retorno === true }
          : null;
      })(),
      tem_gravacao:
        row.answered_at != null &&
        (lerGravacaoNoCrm(row.metadata) !== null || enderecoDaGravacao(lerApi4comDaLigacao(row.metadata)?.gravacao) !== null),
      canal: (row as { provider?: string }).provider === "wacalls" ? "whatsapp" : "telefone",
      transcricao: lerTranscricao(row.metadata)?.situacao ?? null,
    };
  });

  // Filtro de status é pós-mapeamento (o vocabulário rico não existe no
  // banco) — aplicado aqui em vez de no query builder acima.
  const filtered = q.status ? rows.filter((r) => r.status === q.status) : rows;

  return ok(filtered, { requestId });
}

export async function POST(req: NextRequest): Promise<Response> {
  // Guarda de EFEITO do acompanhamento administrativo, ANTES do RBAC e do
  // client de service role: quem está só ACOMPANHANDO a organização de outra
  // pessoa não escreve por ela. Sem esta linha, um acompanhamento somente
  // leitura originava ligação, cadastrava número e trocava a credencial do
  // tronco — em nome do cliente, com a trilha apontando para ele.
  const acompanhamentoNegado = await requireSupportWrite();
  if (acompanhamentoNegado) return acompanhamentoNegado;

  const requestId = randomUUID();
  const authz = await requireRole("manager", { requestId, resource: "voice_calls" });
  if (!authz.ok) return authz.response;
  const { user: authUser, org: activeOrg } = authz;

  let input;
  try {
    input = await validateRequest(createCallSchema, req);
  } catch (err) {
    if (err instanceof ApiError) {
      return fail(err.code, err.message, err.status, {
        details: err.details as Record<string, unknown> | undefined,
        requestId,
      });
    }
    throw err;
  }

  const supabase = await createClient();

  // Ligar para pessoal é envio para fora da operação (spec 21, etapa 12): a
  // discagem recusa como o `send` recusa — sem exceção, em todo papel que
  // alcança esta rota. Via lead, resolve o contato do negócio antes de
  // perguntar; sem contato ligado, não há o que vetar.
  let contatoId: string | null = input.contactId ?? null;
  {
    if (!contatoId && input.leadId) {
      const { data: negocio } = await supabase
        .from("crm_leads")
        .select("contact_id")
        .eq("organization_id", activeOrg.orgId)
        .eq("id", input.leadId)
        .maybeSingle();
      contatoId = ((negocio as { contact_id?: string | null } | null)?.contact_id ?? null) as
        | string
        | null;
    }
    if (contatoId) {
      const { data: alvo } = await supabase
        .from("contacts")
        .select("is_personal, is_blocked, consent")
        .eq("organization_id", activeOrg.orgId)
        .eq("id", contatoId)
        .maybeSingle();
      const a = alvo as { is_personal?: boolean; is_blocked?: boolean; consent?: unknown } | null;
      if (a?.is_personal === true) {
        return fail("forbidden", "Contato marcado como pessoal.", 403, { requestId });
      }
      // NAUTILUS (6.6): a mesma regra da ligação da IA vale para a manual —
      // quem pediu para sair, ou pediu para não receber ligação, não é discado.
      if (a?.is_blocked === true) {
        return fail("ligacao_recusada", MENSAGEM_DE_NAO_LIGAR.contato_bloqueado, 422, { requestId });
      }
      if (recusouLigacao(a?.consent)) {
        return fail("ligacao_recusada", MENSAGEM_DE_NAO_LIGAR.recusou_ligacao, 422, { requestId });
      }
    }
  }

  // AS RECUSAS PELO NÚMERO (`lib/voice/recusa-pelo-numero.ts`). O que se disca
  // é o número do corpo, então é ele que responde: toda ficha que o tem, em
  // qualquer grafia ou como extra, e a lista de exclusão da empresa. O diálogo
  // "Nova ligação" manda só o número, e sem esta conferência nada era perguntado.
  const fichas = await fichasDoNumero(supabase, activeOrg.orgId, input.toNumber);
  if (fichas === null) {
    return fail("internal_error", "Não consegui conferir o número nos contatos.", 500, { requestId });
  }
  // Com contato (ou negócio) no corpo, o número tem de ser dele, ou de ninguém:
  // um contato liberado não empresta a vez ao número de outro.
  if (contatoId && fichas.length > 0 && !fichas.some((f) => f.id === contatoId)) {
    return fail(
      "numero_de_outro_contato",
      "Este número pertence a outro contato. Ligue a partir da ficha dele.",
      422,
      { requestId },
    );
  }
  const recusaDoNumero = recusaDasFichas(fichas);
  if (recusaDoNumero) {
    return fail(recusaDoNumero.codigo, recusaDoNumero.mensagem, recusaDoNumero.status, { requestId });
  }
  // A lista de exclusão guarda o hash do telefone, que a sessão não lê: a
  // consulta é do servidor, sempre com a organização da sessão.
  const excluido = await numeroNaListaDeExclusao(createAdminClient(), activeOrg.orgId, input.toNumber);
  if (excluido === null) {
    return fail("internal_error", "Não consegui conferir a lista de exclusão.", 500, { requestId });
  }
  if (excluido) {
    return fail(RECUSA_NUMERO_EXCLUIDO.codigo, RECUSA_NUMERO_EXCLUIDO.mensagem, RECUSA_NUMERO_EXCLUIDO.status, { requestId });
  }
  // O histórico e o limite diário enxergam a ligação pelo contato: com o
  // contato do corpo quando veio, senão o dono do número.
  const contatoDaLigacao = input.contactId ?? fichaPrincipal(fichas, input.toNumber)?.id ?? null;

  // Trunk da organização (Configurações > Trunk SIP). O tronco global
  // (`VOIP_TRUNK_ENDPOINT`) só vale para quem nunca cadastrou o próprio: quem
  // cadastrou e DESLIGOU decidiu não ligar, e a ligação manual não pode furar
  // essa decisão pelo tronco do servidor (a fila da IA já recusa nesse caso,
  // `pode-ligar.ts`).
  const { data: trunkConfig, error: erroDoTronco } = await supabase
    .from("voip_trunk_settings")
    .select("is_active")
    .eq("organization_id", activeOrg.orgId)
    .maybeSingle();
  if (erroDoTronco) {
    return fail("internal_error", "Não consegui ler o trunk SIP desta organização.", 500, { requestId });
  }
  if (trunkConfig && !trunkConfig.is_active) {
    return fail(
      "trunk_disabled",
      "O trunk SIP desta organização está desligado. Para fazer ligações, ative-o em Configurações > Trunk SIP.",
      422,
      { requestId },
    );
  }
  // O endpoint é sempre o derivado da organização, nunca o valor gravado na
  // linha: é o nome da seção que a tela manda colar no pjsip.conf.
  const trunkEndpoint = trunkConfig ? troncoDaOrganizacao(activeOrg.orgId) : process.env.VOIP_TRUNK_ENDPOINT;
  if (!trunkEndpoint) {
    return fail(
      "trunk_not_configured",
      "Nenhum trunk SIP configurado para esta organização (Configurações > Trunk SIP).",
      422,
      { requestId },
    );
  }

  // Gerado ANTES do insert e passado como `channelId` pro ARI (originateCall):
  // fecha a race entre o worker recebendo StasisStart (via WebSocket, processo
  // separado) e este handler gravando asterisk_channel_id DEPOIS que o ARI
  // responde — se o Stasis chegar primeiro, a linha já existe com o id certo,
  // nunca precisa de um update() separado torcendo pra chegar a tempo.
  const channelId = randomUUID();

  const { data: callRow, error: insertError } = await supabase
    .from("voice_calls")
    .insert({
      organization_id: activeOrg.orgId,
      provider: "sip",
      direction: "outbound",
      status: "ringing",
      peer_phone: input.toNumber,
      lead_id: input.leadId ?? null,
      contact_id: contatoDaLigacao,
      owner_user_id: input.mode === "human" ? authUser.id : null,
      handled_by: input.mode === "human" ? "human" : "ai",
      started_at: new Date().toISOString(),
      asterisk_channel_id: channelId,
    })
    .select()
    .single();

  if (insertError || !callRow) {
    return fail("internal_error", insertError?.message ?? "failed_to_create_call", 500, { requestId });
  }

  try {
    const channel = await originateCall({
      toNumber: input.toNumber,
      fromNumber: process.env.VOIP_DEFAULT_CALLER_ID,
      trunkEndpoint,
      callerLabel: input.mode,
      channelId,
    });

    await audit({
      action: "call.created",
      actorUserId: authUser.id,
      organizationId: activeOrg.orgId,
      resourceType: "voice_calls",
      resourceId: callRow.id,
      requestId,
      metadata: { direction: "outbound", mode: input.mode, to_number: input.toNumber },
    });

    return ok({ callId: callRow.id, channelId: channel.id }, { status: 201, requestId });
  } catch (err) {
    await supabase.from("voice_calls").update({ status: "ended", end_reason: "failed" }).eq("id", callRow.id);
    return fail("originate_failed", err instanceof Error ? err.message : "originate_failed", 502, { requestId });
  }
}
