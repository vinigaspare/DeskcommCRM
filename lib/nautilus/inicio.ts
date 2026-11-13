/**
 * NAUTILUS: A TELA INÍCIO (Etapa 5 da repaginação, direção A).
 *
 * "O que precisa de você hoje", em seis blocos, cada um com o link que resolve:
 * conversas esperando alguém da equipe, tarefas de hoje (e atrasadas),
 * compromissos de hoje, negócios parados, avisos da Central e o mês contra a
 * meta de vendas. Tudo lido com o cliente do usuário: a RLS de cada tabela
 * decide o que ele alcança, e cada leitura que falha vira bloco vazio com aviso,
 * nunca a tela inteira quebrada.
 */
import type { SupabaseClient } from "@supabase/supabase-js";

import { filtroDeNegocioSemPessoal, idsDeContatosPessoais } from "@/lib/contacts/contato-pessoal";
import { isoLocalComOffset } from "@/lib/tempo/agora";

/** Negócio sem mexer há este tanto de dias entra em "parados". */
export const DIAS_PARA_PARADO = 3;

/** A porta de cada bloco do Início: é ela que diz se o bloco cabe na interface da pessoa. */
export const PORTA_DO_BLOCO = {
  conversas: "/app/inbox",
  tarefas: "/app/tasks",
  agenda: "/app/agenda",
  parados: "/app/kanban",
  avisos: "/app/ai/inbox",
  meta: "/app/kanban",
} as const;
export type BlocoDoInicioId = keyof typeof PORTA_DO_BLOCO;

/**
 * Os blocos que esta pessoa vê. A interface completa mostra todos, como sempre:
 * quem filtra por papel são as leituras com RLS. Só a interface recortada tira um
 * bloco, e é apresentação, não autorização.
 */
export function blocosDaInterface(
  recortada: boolean,
  portasVisiveis: readonly string[],
): ReadonlySet<BlocoDoInicioId> {
  const ids = Object.keys(PORTA_DO_BLOCO) as BlocoDoInicioId[];
  return new Set(recortada ? ids.filter((id) => portasVisiveis.includes(PORTA_DO_BLOCO[id])) : ids);
}
const LIMITE_POR_BLOCO = 5;

export function limitesDoDia(agora: Date, fuso: string): { inicio: Date; fim: Date; diaIso: string } {
  const iso = isoLocalComOffset(agora, fuso);
  const diaIso = iso.slice(0, 10);
  const offset = iso.slice(19);
  const inicio = new Date(`${diaIso}T00:00:00${offset}`);
  return { inicio, fim: new Date(inicio.getTime() + 86_400_000), diaIso };
}

export function saudacao(agora: Date, fuso: string): "Bom dia" | "Boa tarde" | "Boa noite" {
  const hora = Number(isoLocalComOffset(agora, fuso).slice(11, 13));
  if (hora >= 5 && hora < 12) return "Bom dia";
  if (hora >= 12 && hora < 18) return "Boa tarde";
  return "Boa noite";
}

export interface ConversaCrua {
  id: string;
  status: string;
  is_group: boolean | null;
  last_inbound_at: string | null;
  last_outbound_at: string | null;
  contacts: { name: string | null; display_name: string | null; phone_number: string | null; address_book_name: string | null } | null;
}

/**
 * Esperando alguém da equipe: o cliente falou por último, a conversa está
 * aberta e não é a IA que está atendendo. Mais antiga primeiro.
 */
export function esperandoResposta(conversas: readonly ConversaCrua[]): ConversaCrua[] {
  return conversas
    .filter(
      (c) =>
        !c.is_group &&
        ["open", "claimed"].includes(c.status) &&
        !!c.last_inbound_at &&
        (!c.last_outbound_at || c.last_inbound_at > c.last_outbound_at),
    )
    .sort((a, b) => (a.last_inbound_at! < b.last_inbound_at! ? -1 : 1));
}

export interface BlocoDoInicio<T> {
  total: number;
  itens: T[];
  falhou: boolean;
}

export interface DadosDoInicio {
  conversas: BlocoDoInicio<{ id: string; contato: ConversaCrua["contacts"]; desde: string }>;
  tarefas: BlocoDoInicio<{ id: string; titulo: string; prazo: string | null; atrasada: boolean }>;
  agenda: BlocoDoInicio<{ id: string; titulo: string; inicio: string }>;
  parados: BlocoDoInicio<{ id: string; titulo: string; desde: string }>;
  avisos: BlocoDoInicio<{ id: string; titulo: string; grave: boolean }>;
  meta: { ganhas: number; alvo: number | null; falhou: boolean };
}

function vazio<T>(falhou = true): BlocoDoInicio<T> {
  return { total: 0, itens: [], falhou };
}

export async function carregarInicio(
  supabase: SupabaseClient,
  ctx: { orgId: string; userId: string; fuso: string; agora: Date },
): Promise<DadosDoInicio> {
  const { orgId, userId, fuso, agora } = ctx;
  const { inicio, fim, diaIso } = limitesDoDia(agora, fuso);
  const corteParado = new Date(agora.getTime() - DIAS_PARA_PARADO * 86_400_000).toISOString();
  const inicioDoMes = `${diaIso.slice(0, 7)}-01`;
  // Negócio de contato pessoal não entra em "parados": o título e o contato
  // ficam fora da tela e do contexto da barra de pergunta, que reusa este bloco.
  // A conversa de pessoal a RLS já tira da sessão (migration 9960); o negócio,
  // não, então o filtro é daqui.
  const semPessoal = filtroDeNegocioSemPessoal(await idsDeContatosPessoais(supabase, orgId));

  let consultaDeParados = supabase
    .from("crm_leads")
    .select("id, title, stage_changed_at, last_activity_at", { count: "exact" })
    .eq("organization_id", orgId)
    .eq("status", "open")
    .lt("stage_changed_at", corteParado)
    .or(`last_activity_at.is.null,last_activity_at.lt.${corteParado}`);
  if (semPessoal) consultaDeParados = consultaDeParados.or(semPessoal);

  const [conv, tarefas, agenda, parados, avisos, metas, ganhas] = await Promise.all([
    supabase
      .from("conversations")
      .select("id, status, is_group, last_inbound_at, last_outbound_at, contacts(name, display_name, phone_number, address_book_name)")
      .eq("organization_id", orgId)
      .in("status", ["open", "claimed"])
      .order("last_message_at", { ascending: false })
      .limit(200),
    supabase
      .from("crm_tasks")
      .select("id, title, due_date", { count: "exact" })
      .eq("organization_id", orgId)
      .in("status", ["pending", "in_progress"])
      .or(`assigned_to.eq.${userId},assigned_to.is.null`)
      .lt("due_date", fim.toISOString())
      .order("due_date", { ascending: true })
      .limit(LIMITE_POR_BLOCO),
    supabase
      .from("calendar_appointments")
      .select("id, title, starts_at", { count: "exact" })
      .eq("organization_id", orgId)
      .neq("status", "cancelled")
      .gte("starts_at", inicio.toISOString())
      .lt("starts_at", fim.toISOString())
      .order("starts_at", { ascending: true })
      .limit(LIMITE_POR_BLOCO),
    consultaDeParados.order("stage_changed_at", { ascending: true }).limit(LIMITE_POR_BLOCO),
    supabase
      .from("agent_inbox_items")
      .select("id, title, severity", { count: "exact" })
      .eq("organization_id", orgId)
      .eq("status", "open")
      .or(`para_user_id.is.null,para_user_id.eq.${userId}`)
      .order("created_at", { ascending: false })
      .limit(3),
    supabase
      .from("crm_metas")
      .select("alvo")
      .eq("organization_id", orgId)
      .eq("indicador", "vendas_ganhas")
      .eq("periodo", inicioDoMes),
    supabase
      .from("crm_leads")
      .select("id", { count: "exact", head: true })
      .eq("organization_id", orgId)
      .eq("status", "won")
      .gte("closed_at", new Date(`${inicioDoMes}T00:00:00${isoLocalComOffset(agora, fuso).slice(19)}`).toISOString()),
  ]);

  const esperando = conv.error ? null : esperandoResposta((conv.data ?? []) as unknown as ConversaCrua[]);
  const alvos = (metas.data ?? []).map((m) => Number(m.alvo)).filter((n) => Number.isFinite(n));

  return {
    conversas: esperando
      ? {
          total: esperando.length,
          itens: esperando.slice(0, LIMITE_POR_BLOCO).map((c) => ({ id: c.id, contato: c.contacts, desde: c.last_inbound_at! })),
          falhou: false,
        }
      : vazio(),
    tarefas: tarefas.error
      ? vazio()
      : {
          total: tarefas.count ?? 0,
          itens: (tarefas.data ?? []).map((t) => ({
            id: t.id,
            titulo: t.title,
            prazo: t.due_date,
            atrasada: !!t.due_date && new Date(t.due_date) < inicio,
          })),
          falhou: false,
        },
    agenda: agenda.error
      ? vazio()
      : {
          total: agenda.count ?? 0,
          itens: (agenda.data ?? []).map((a) => ({ id: a.id, titulo: a.title, inicio: a.starts_at })),
          falhou: false,
        },
    parados: parados.error
      ? vazio()
      : {
          total: parados.count ?? 0,
          itens: (parados.data ?? []).map((l) => ({ id: l.id, titulo: l.title, desde: l.stage_changed_at })),
          falhou: false,
        },
    avisos: avisos.error
      ? vazio()
      : {
          total: avisos.count ?? 0,
          itens: (avisos.data ?? []).map((a) => ({ id: a.id, titulo: a.title, grave: a.severity === "critical" })),
          falhou: false,
        },
    meta: {
      ganhas: ganhas.count ?? 0,
      alvo: alvos.length > 0 ? alvos.reduce((s, n) => s + n, 0) : null,
      falhou: !!ganhas.error || !!metas.error,
    },
  };
}
