/**
 * NAUTILUS: "Acompanhar a IA" numa tela só (repaginação, Etapa 9).
 *
 * Três perguntas do dono, nos últimos 7 dias: o que a IA respondeu, onde ela
 * passou para uma pessoa e quanto gastou no mês. Tudo vem do que já existe:
 * `messages.sent_via = 'ai'`, a atividade `handoff_triggered` (a mesma da linha
 * do tempo) e o orçamento de IA da empresa. Leitura com a sessão de quem abre
 * (RLS); o orçamento vem pronto de quem chama.
 */
import type { SupabaseClient } from "@supabase/supabase-js";

import { FRASE_DO_MOTIVO, MOTIVOS_DA_PASSAGEM, type MotivoDaPassagem } from "@/lib/escalacao/passagem";
import { rotuloParaAEquipe } from "@/lib/contacts/rotulo-do-contato";

export const DIAS_DO_ACOMPANHAR = 7;
const ULTIMAS = 8;
const TETO_PARA_CONTAR_CONVERSAS = 5000;

type ContatoDaLinha = { name?: string | null; display_name?: string | null; phone_number?: string | null; address_book_name?: string | null } | null;

export interface RespostaDaIa {
  conversa: string;
  contato: string;
  texto: string;
  quando: string;
}

export interface PassagemParaPessoa {
  conversa: string | null;
  contato: string;
  /** O código do motivo (vira frase na tela) ou o texto que o sistema gravou. */
  motivo: string;
  quando: string;
}

export interface Acompanhar {
  respostas: { total: number; conversas: number; ultimas: RespostaDaIa[] };
  passagens: { total: number; ultimas: PassagemParaPessoa[] };
}

/** Quantas conversas diferentes as respostas tocaram. */
export function conversasDistintas(linhas: readonly { conversation_id: string | null }[]): number {
  return new Set(linhas.map((l) => l.conversation_id).filter(Boolean)).size;
}

/** O código conhecido vira a frase do sistema; o resto aparece como veio. */
export function ehMotivoConhecido(motivo: string): motivo is MotivoDaPassagem {
  return (MOTIVOS_DA_PASSAGEM as readonly string[]).includes(motivo);
}

export function fraseDoMotivo(motivo: string): string {
  return ehMotivoConhecido(motivo) ? FRASE_DO_MOTIVO[motivo] : motivo;
}

function rotulo(contato: ContatoDaLinha, reserva: string): string {
  return contato ? rotuloParaAEquipe(contato) : reserva;
}

export async function carregarAcompanhar(
  supabase: SupabaseClient,
  ctx: { orgId: string; agora: Date },
): Promise<Acompanhar> {
  const desde = new Date(ctx.agora.getTime() - DIAS_DO_ACOMPANHAR * 86_400_000).toISOString();
  const [total, conversas, ultimas, passagensTotal, passagens] = await Promise.all([
    supabase
      .from("messages")
      .select("id", { count: "exact", head: true })
      .eq("organization_id", ctx.orgId)
      .eq("sent_via", "ai")
      .gte("created_at", desde),
    supabase
      .from("messages")
      .select("conversation_id")
      .eq("organization_id", ctx.orgId)
      .eq("sent_via", "ai")
      .gte("created_at", desde)
      .limit(TETO_PARA_CONTAR_CONVERSAS),
    supabase
      .from("messages")
      .select("conversation_id, body, created_at, contacts(name, display_name, phone_number, address_book_name)")
      .eq("organization_id", ctx.orgId)
      .eq("sent_via", "ai")
      .gte("created_at", desde)
      .order("created_at", { ascending: false })
      .limit(ULTIMAS),
    supabase
      .from("crm_lead_activities")
      .select("id", { count: "exact", head: true })
      .eq("organization_id", ctx.orgId)
      .eq("type", "handoff_triggered")
      .gte("performed_at", desde),
    supabase
      .from("crm_lead_activities")
      .select("reason, payload, performed_at, contacts(name, display_name, phone_number, address_book_name), crm_leads(title)")
      .eq("organization_id", ctx.orgId)
      .eq("type", "handoff_triggered")
      .gte("performed_at", desde)
      .order("performed_at", { ascending: false })
      .limit(ULTIMAS),
  ]);
  const falha = [total.error, conversas.error, ultimas.error, passagensTotal.error, passagens.error].find((e) => e);
  if (falha) throw new Error(falha.message);

  return {
    respostas: {
      total: total.count ?? 0,
      conversas: conversasDistintas((conversas.data ?? []) as { conversation_id: string | null }[]),
      ultimas: (ultimas.data ?? []).map((m) => ({
        conversa: m.conversation_id as string,
        contato: rotulo(m.contacts as unknown as ContatoDaLinha, "—"),
        texto: ((m.body as string | null) ?? "").slice(0, 200),
        quando: m.created_at as string,
      })),
    },
    passagens: {
      total: passagensTotal.count ?? 0,
      ultimas: (passagens.data ?? []).map((a) => {
        const payload = (a.payload ?? {}) as { reason?: unknown; conversation_id?: unknown };
        const motivo = typeof payload.reason === "string" ? payload.reason : ((a.reason as string | null) ?? "");
        const negocio = a.crm_leads as unknown as { title?: string | null } | null;
        return {
          conversa: typeof payload.conversation_id === "string" ? payload.conversation_id : null,
          contato: rotulo(a.contacts as unknown as ContatoDaLinha, negocio?.title ?? "—"),
          motivo,
          quando: a.performed_at as string,
        };
      }),
    },
  };
}
