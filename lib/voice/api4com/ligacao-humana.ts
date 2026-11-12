/**
 * NAUTILUS (Fase 2 do plano de paridade com a 3C): a pessoa liga pelo CRM.
 *
 * O botão "Ligar" da ficha pede a ligação com o token e o ramal da própria
 * pessoa (`lib/voice/api4com/linha.ts`). A API4COM toca primeiro o ramal, o
 * Webphone dela atende sozinho, e só então a API4COM liga para o cliente: o 200
 * do `POST /calls` diz que o Webphone atendeu, não que o cliente atendeu.
 *
 * O registro é a linha de `voice_calls` (`handled_by = 'human'`), criada ANTES do
 * pedido para o aviso achar a linha mesmo que chegue antes da resposta. Ela
 * fecha por um de dois caminhos, o que vier primeiro:
 *
 *  - o aviso `channel-hangup` do webhook (`refletirAvisoNaLigacaoHumana`), quando
 *    a instalação tem endereço público;
 *  - a rodada do cron `ligacao-humana` (`fecharLigacoesPelaLista`), que procura
 *    a ligação no `GET /calls` do ramal pelo nosso id no `metadata`.
 *
 * Fechar é condicional (`status <> 'ended'`): os dois caminhos podem chegar, e
 * só o primeiro escreve a linha do tempo do negócio.
 */
import type { SupabaseClient } from "@supabase/supabase-js";

import { audit } from "@/lib/audit";
import { emitLeadActivity } from "@/lib/leads/activity-emitter";
import { logger } from "@/lib/logger";
import { idsDeOrgsParadas } from "@/lib/organizacao/operante";

import { carregarContextoParaLigar, decidirSePodeLigar, type FatosParaLigar } from "../ligacao-ia/pode-ligar";
import type { MotivoDeNaoLigar } from "../ligacao-ia/missao";
import { ErroDaApi4com, lerRamal, listarLigacoesDoRamal, pedirLigacao, type LigacaoDoRamal } from "./cliente";
import { lerLinha, marcarTokenInvalido } from "./linha";
import { recusaDoStatus, type RecusaDaApi4com, type ResultadoDaPessoa } from "./vocabulario";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Admin = SupabaseClient<any>;
type Fetch = typeof fetch;

export {
  lerLigacaoHumana,
  MENSAGEM_DA_RECUSA,
  RECUSAS_DA_API4COM,
  recusaDoStatus,
  RESULTADOS_DA_PESSOA,
  ROTULO_DO_RESULTADO_DA_PESSOA,
  type MetadadoDaLigacaoHumana,
  type RecusaDaApi4com,
  type ResultadoDaPessoa,
} from "./vocabulario";

/**
 * A régua de quem pode receber ligação é a mesma da IA (pediu para sair, recusou
 * ligação, lista de exclusão, contato pessoal), menos o que é só da IA: agente de
 * voz, tronco, limite do dia e a pausa depois de um resultado, que existem para a
 * IA não insistir sozinha. A pessoa decide quando ligar de novo.
 */
export function decidirSePessoaPodeLigar(f: FatosParaLigar): { ok: true } | { ok: false; motivo: MotivoDeNaoLigar } {
  return decidirSePodeLigar({
    ...f,
    agenteDeVozId: "-",
    troncoEndpoint: "-",
    ligacoesDaIaHoje: 0,
    maxPorDia: Number.POSITIVE_INFINITY,
    pausaPorResultado: false,
  });
}

async function juntarNoMetadado(admin: Admin, ligacaoId: string, orgId: string, parcial: { api4com?: Record<string, unknown>; ligacao_humana?: Record<string, unknown> }) {
  const { data } = await admin.from("voice_calls").select("metadata").eq("id", ligacaoId).eq("organization_id", orgId).maybeSingle();
  const metadata = ((data as { metadata?: Record<string, unknown> } | null)?.metadata ?? {}) as Record<string, unknown>;
  const novo = { ...metadata };
  for (const [chave, valor] of Object.entries(parcial)) {
    novo[chave] = { ...((metadata[chave] as Record<string, unknown> | undefined) ?? {}), ...valor };
  }
  await admin.from("voice_calls").update({ metadata: novo }).eq("id", ligacaoId).eq("organization_id", orgId);
}

export type ResultadoDeLigarPelaLinha =
  | { ok: true; ligacaoId: string; semResposta: boolean }
  | { ok: false; motivo: MotivoDeNaoLigar | RecusaDaApi4com | "sem_linha" | "em_ligacao" | "sem_negocio"; ligacaoId?: string };

/** Uma ligação aberta da pessoa nos últimos minutos bloqueia a próxima: a API4COM pede uma por vez. */
const JANELA_DE_LIGACAO_ABERTA_MS = 5 * 60_000;

export async function ligarPelaLinha(p: {
  admin: Admin;
  orgId: string;
  userId: string;
  leadId: string;
  gateway: string;
  agora?: Date;
  fetch?: Fetch;
}): Promise<ResultadoDeLigarPelaLinha> {
  const agora = p.agora ?? new Date();
  const linha = await lerLinha(p.admin, p.orgId, p.userId);
  if (!linha) return { ok: false, motivo: "sem_linha" };
  if (linha.situacao === "token_invalido") return { ok: false, motivo: "token_invalido" };

  const contexto = await carregarContextoParaLigar(p.admin, p.orgId, p.leadId, agora);
  if (!contexto.negocio) return { ok: false, motivo: "sem_negocio" };
  const decisao = decidirSePessoaPodeLigar(contexto.fatos);
  if (!decisao.ok) return { ok: false, motivo: decisao.motivo };
  const contato = contexto.fatos.contato!;

  const { data: aberta } = await p.admin
    .from("voice_calls")
    .select("id")
    .eq("organization_id", p.orgId)
    .eq("owner_user_id", p.userId)
    .eq("handled_by", "human")
    .eq("provider", "sip")
    .neq("status", "ended")
    .gte("created_at", new Date(agora.getTime() - JANELA_DE_LIGACAO_ABERTA_MS).toISOString())
    .limit(1)
    .maybeSingle();
  if (aberta) return { ok: false, motivo: "em_ligacao" };

  const { data: criada, error } = await p.admin
    .from("voice_calls")
    .insert({
      organization_id: p.orgId,
      provider: "sip",
      direction: "outbound",
      handled_by: "human",
      status: "ringing",
      peer_phone: contato.phone_number!.replace(/\D/g, ""),
      contact_id: contato.id,
      lead_id: p.leadId,
      owner_user_id: p.userId,
      created_by: p.userId,
      started_at: agora.toISOString(),
      metadata: { ligacao_humana: { ramal: linha.ramal }, api4com: { pedida_em: agora.toISOString(), ramal: linha.ramal } },
    })
    .select("id")
    .single();
  if (error || !criada) throw new Error(`ligar pelo CRM: ${error?.message ?? "linha não criada"}`);
  const ligacaoId = (criada as { id: string }).id;

  try {
    const { id } = await pedirLigacao(
      {
        token: linha.token,
        ramal: linha.ramal,
        destino: contato.phone_number!,
        // Só ids, em texto: a documentação pede que nada pessoal vá aqui.
        metadata: { gateway: p.gateway, empresa: p.orgId, negocio: p.leadId, ligacao: ligacaoId },
      },
      p.fetch,
    );
    await juntarNoMetadado(p.admin, ligacaoId, p.orgId, { api4com: { id } });
  } catch (err) {
    if (err instanceof ErroDaApi4com && err.semResposta) {
      // A ligação pode ter saído: a linha fica aberta e a rodada procura na lista.
      logger.warn("[voz/ligar] POST /calls sem resposta; não repete", { voice_call_id: ligacaoId });
      await juntarNoMetadado(p.admin, ligacaoId, p.orgId, { api4com: { sem_resposta_em: agora.toISOString() } });
      return { ok: true, ligacaoId, semResposta: true };
    }
    const status = err instanceof ErroDaApi4com ? err.status : null;
    const recusa = recusaDoStatus(status);
    await p.admin
      .from("voice_calls")
      .update({ status: "ended", ended_at: agora.toISOString(), end_reason: "failed" })
      .eq("id", ligacaoId)
      .eq("organization_id", p.orgId);
    await juntarNoMetadado(p.admin, ligacaoId, p.orgId, {
      api4com: { erro: { status, codigo: err instanceof ErroDaApi4com ? err.codigo : null } },
      ligacao_humana: { recusa },
    });
    if (recusa === "token_invalido") await marcarTokenInvalido(p.admin, p.orgId, linha.id);
    if (recusa === "ramal") await atualizarRamal(p.admin, p.orgId, linha.id, linha.token, p.fetch);
    if (!(err instanceof ErroDaApi4com)) logger.error("[voz/ligar] pedido falhou", { voice_call_id: ligacaoId, error: String(err).slice(0, 200) });
    return { ok: false, motivo: recusa, ligacaoId };
  }

  await audit({
    action: "voice.human_call_started",
    actorUserId: p.userId,
    organizationId: p.orgId,
    resourceType: "voice_calls",
    resourceId: ligacaoId,
    metadata: { lead_id: p.leadId, ramal: linha.ramal },
  });
  return { ok: true, ligacaoId, semResposta: false };
}

/** O ramal mudou ou saiu (404): a documentação manda buscar de novo. */
async function atualizarRamal(admin: Admin, orgId: string, linhaId: string, token: string, f?: Fetch) {
  try {
    const r = await lerRamal(token, f);
    if (r) await admin.from("voice_user_lines").update({ ramal: r.username, dominio: r.domain }).eq("organization_id", orgId).eq("id", linhaId);
  } catch {
    // Fica para a próxima tentativa.
  }
}

// ---------------------------------------------------------------------------
// Fim da ligação
// ---------------------------------------------------------------------------

export interface FimDaLigacaoHumana {
  /** Quando terminou; sem o dado, a hora em que soubemos. */
  terminou: Date;
  duracaoS: number | null;
  causa: string | null;
  gravacao: string | null;
}

/** O `end_reason` que a tela de Chamadas já sabe traduzir (`mapStatusParaApi`). */
export function motivoDoFim(causa: string | null, atendeu: boolean): string {
  if (atendeu) return "normal";
  switch ((causa ?? "").toUpperCase()) {
    case "USER_BUSY":
    case "CALL_REJECTED":
      return "busy";
    case "ORIGINATOR_CANCEL":
      return "cancelled";
    case "UNALLOCATED_NUMBER":
    case "INVALID_NUMBER_FORMAT":
    case "NO_ROUTE_DESTINATION":
      return "failed";
    default:
      return "timeout";
  }
}

interface LinhaAberta {
  id: string;
  organization_id: string;
  owner_user_id: string | null;
  lead_id: string | null;
  contact_id: string | null;
  metadata: Record<string, unknown> | null;
}

function duracaoLegivel(s: number): string {
  if (s < 60) return `${s} s`;
  const min = Math.floor(s / 60);
  const resto = s % 60;
  return resto ? `${min} min ${resto} s` : `${min} min`;
}

/** Fecha a linha uma vez só e escreve a linha do tempo do negócio. `true` quando fechou agora. */
export async function fecharLigacaoHumana(admin: Admin, l: LinhaAberta, fim: FimDaLigacaoHumana, extra: { sem_retorno?: boolean } = {}): Promise<boolean> {
  const duracao = fim.duracaoS != null && fim.duracaoS > 0 ? Math.round(fim.duracaoS) : 0;
  const atendeu = duracao > 0;
  const metadata = l.metadata ?? {};
  const api4com = (metadata.api4com as Record<string, unknown> | undefined) ?? {};
  const humana = (metadata.ligacao_humana as Record<string, unknown> | undefined) ?? {};
  const { data, error } = await admin
    .from("voice_calls")
    .update({
      status: "ended",
      answered_at: atendeu ? new Date(fim.terminou.getTime() - duracao * 1000).toISOString() : null,
      ended_at: fim.terminou.toISOString(),
      duration_ms: duracao * 1000,
      end_reason: extra.sem_retorno ? "failed" : motivoDoFim(fim.causa, atendeu),
      metadata: {
        ...metadata,
        api4com: { ...api4com, gravacao: fim.gravacao ?? (api4com.gravacao as string | null | undefined) ?? null, causa: fim.causa },
        ligacao_humana: { ...humana, ...(extra.sem_retorno ? { sem_retorno: true } : {}) },
      },
    })
    .eq("id", l.id)
    .eq("organization_id", l.organization_id)
    .neq("status", "ended")
    .select("id");
  if (error) throw new Error(`fechar ligação: ${error.message}`);
  if (!((data ?? []) as unknown[]).length) return false;

  if (l.lead_id && l.owner_user_id && !extra.sem_retorno) {
    const r = await emitLeadActivity(admin, {
      organizationId: l.organization_id,
      leadId: l.lead_id,
      contactId: l.contact_id,
      type: atendeu ? "voice_call" : "voice_call_unanswered",
      sourceModule: "voice_calls",
      sourceId: l.id,
      actor: { type: "user", id: l.owner_user_id },
      reason: atendeu ? `Ligação pelo CRM, ${duracaoLegivel(duracao)} de conversa.` : "Ligação pelo CRM: o contato não atendeu.",
      payload: { ligacao_humana: true, duracao_s: duracao },
    });
    if (!r.ok) logger.warn("[voz/ligar] atividade da ligação não gravada", { voice_call_id: l.id, error: r.error });
  }
  return true;
}

/**
 * Chamado pelo aviso da API4COM depois de gravá-lo (`lib/voice/api4com/aviso.ts`).
 * Só mexe em ligação feita por pessoa; a da IA quem fecha é o agente de voz.
 */
export async function refletirAvisoNaLigacaoHumana(
  admin: Admin,
  aviso: { eventType: "channel-answer" | "channel-hangup"; duration?: number | null; hangupCause?: string | null; recordUrl?: string | null },
  ids: { empresa: string; ligacao: string },
  agora: Date,
): Promise<void> {
  const { data } = await admin
    .from("voice_calls")
    .select("id, organization_id, owner_user_id, lead_id, contact_id, metadata, handled_by, status")
    .eq("id", ids.ligacao)
    .eq("organization_id", ids.empresa)
    .maybeSingle();
  const l = data as (LinhaAberta & { handled_by: string | null; status: string }) | null;
  if (!l || l.handled_by !== "human" || l.status === "ended") return;
  if (aviso.eventType === "channel-answer") {
    await admin
      .from("voice_calls")
      .update({ status: "connected", answered_at: agora.toISOString() })
      .eq("id", l.id)
      .eq("organization_id", l.organization_id)
      .neq("status", "ended");
    return;
  }
  // As horas do aviso vêm sem fuso ("2026-10-23 14:02:11"): vale a hora em que
  // o aviso chegou, que é a do fim, e a duração que ele diz.
  await fecharLigacaoHumana(admin, l, { terminou: agora, duracaoS: aviso.duration ?? null, causa: aviso.hangupCause ?? null, gravacao: aviso.recordUrl ?? null });
}

/** Sem notícia da ligação depois disto, ela fecha sem resultado. */
export const DESISTE_DE_PROCURAR_MS = 2 * 60 * 60_000;
const POR_RODADA = 50;

export interface RodadaDeFechar {
  verificadas: number;
  fechadas: number;
  sem_retorno: number;
  falharam: number;
}

/**
 * A rodada do cron `ligacao-humana`: as ligações feitas por pessoa que seguem
 * abertas são procuradas no `GET /calls` do ramal da dona, com o token dela.
 */
export async function fecharLigacoesPelaLista(admin: Admin, ctx: { agora: Date }, deps: { fetch?: Fetch } = {}): Promise<RodadaDeFechar> {
  const r: RodadaDeFechar = { verificadas: 0, fechadas: 0, sem_retorno: 0, falharam: 0 };
  const { data, error } = await admin
    .from("voice_calls")
    .select("id, organization_id, owner_user_id, lead_id, contact_id, metadata, created_at")
    .eq("handled_by", "human")
    .eq("provider", "sip")
    .neq("status", "ended")
    .not("metadata->api4com->pedida_em", "is", null)
    .gte("created_at", new Date(ctx.agora.getTime() - 24 * 60 * 60_000).toISOString())
    .order("created_at", { ascending: true })
    .limit(POR_RODADA);
  if (error) throw new Error(`ligações abertas: ${error.message}`);
  const paradas = new Set(await idsDeOrgsParadas(admin));
  const abertas = ((data ?? []) as Array<LinhaAberta & { created_at: string }>).filter((l) => !paradas.has(l.organization_id));

  const porDona = new Map<string, typeof abertas>();
  for (const l of abertas) {
    const chave = `${l.organization_id}:${l.owner_user_id ?? ""}`;
    porDona.set(chave, [...(porDona.get(chave) ?? []), l]);
  }

  for (const grupo of porDona.values()) {
    const { organization_id: orgId, owner_user_id: dona } = grupo[0]!;
    let lista: LigacaoDoRamal[] | null = null;
    const linha = dona ? await lerLinha(admin, orgId, dona) : null;
    if (linha && linha.situacao === "ativa") {
      try {
        lista = await listarLigacoesDoRamal(linha.token, linha.ramal, deps.fetch);
      } catch (err) {
        if (err instanceof ErroDaApi4com && err.status === 401) await marcarTokenInvalido(admin, orgId, linha.id);
        r.falharam += grupo.length;
        logger.warn("[cron/ligacao-humana] lista da API4COM não lida", { status: err instanceof ErroDaApi4com ? err.status : null });
        continue;
      }
    }
    for (const l of grupo) {
      r.verificadas += 1;
      const achada = lista?.find((c) => (c.metadata as { ligacao?: unknown } | null)?.ligacao === l.id);
      try {
        if (achada?.ended_at) {
          const terminou = new Date(achada.ended_at);
          const fechou = await fecharLigacaoHumana(admin, l, {
            terminou: Number.isNaN(terminou.getTime()) ? ctx.agora : terminou,
            duracaoS: achada.duration,
            causa: achada.hangup_cause,
            gravacao: achada.record_url,
          });
          if (fechou) r.fechadas += 1;
        } else if (ctx.agora.getTime() - new Date(l.created_at).getTime() > DESISTE_DE_PROCURAR_MS) {
          const fechou = await fecharLigacaoHumana(admin, l, { terminou: ctx.agora, duracaoS: null, causa: null, gravacao: null }, { sem_retorno: true });
          if (fechou) r.sem_retorno += 1;
        }
      } catch (err) {
        r.falharam += 1;
        logger.warn("[cron/ligacao-humana] ligação não fechada", { voice_call_id: l.id, error: String(err).slice(0, 200) });
      }
    }
  }
  return r;
}

// ---------------------------------------------------------------------------
// O que a pessoa marca depois
// ---------------------------------------------------------------------------

export type ResultadoDeRegistrar = { ok: true } | { ok: false; motivo: "nao_encontrada" | "nao_e_sua" | "aberta" };

export async function registrarResultado(p: {
  admin: Admin;
  orgId: string;
  userId: string;
  podeDeOutros: boolean;
  ligacaoId: string;
  resultado: ResultadoDaPessoa;
  anotacao: string | null;
  agora?: Date;
}): Promise<ResultadoDeRegistrar> {
  const { data } = await p.admin
    .from("voice_calls")
    .select("id, owner_user_id, status, handled_by, lead_id, metadata")
    .eq("id", p.ligacaoId)
    .eq("organization_id", p.orgId)
    .maybeSingle();
  const l = data as { id: string; owner_user_id: string | null; status: string; handled_by: string | null; lead_id: string | null; metadata: Record<string, unknown> | null } | null;
  if (!l || l.handled_by !== "human") return { ok: false, motivo: "nao_encontrada" };
  if (l.owner_user_id !== p.userId && !p.podeDeOutros) return { ok: false, motivo: "nao_e_sua" };
  if (l.status !== "ended") return { ok: false, motivo: "aberta" };
  await juntarNoMetadado(p.admin, l.id, p.orgId, {
    ligacao_humana: { resultado: p.resultado, anotacao: p.anotacao, registrado_em: (p.agora ?? new Date()).toISOString(), registrado_por: p.userId },
  });
  await audit({
    action: "voice.human_call_result_saved",
    actorUserId: p.userId,
    organizationId: p.orgId,
    resourceType: "voice_calls",
    resourceId: l.id,
    metadata: { resultado: p.resultado, lead_id: l.lead_id, com_anotacao: Boolean(p.anotacao) },
  });
  return { ok: true };
}
