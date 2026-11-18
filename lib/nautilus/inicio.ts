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

// A saudação mora em `saudacao.ts`, sem nada de servidor por perto, porque o
// cabeçalho da casca (cliente) também a usa. Fica reexportada daqui.
export { saudacao } from "./saudacao";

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

/* ══════════════════════════════════════════════════════════════════════════
   BASE E, Etapa 2: A TELA HOJE

   O Início redesenhado (DESIGN.md e desenho E aprovado) lê mais do que os seis
   blocos acima: contatos novos contra o período anterior, quem espera há mais
   de 1 hora, a prévia e o canal de cada conversa, o que foi vendido no mês
   contra a meta, o funil por etapa. `carregarInicio` continua como está porque
   a barra de pergunta (`pergunta.ts`) monta o contexto do modelo com ele.

   Tudo lido com o cliente de quem está vendo: a RLS decide o que ele alcança, e
   cada leitura que falha vira bloco com aviso, nunca a tela quebrada.
   ══════════════════════════════════════════════════════════════════════════ */

export const PERIODOS_DO_INICIO = ["hoje", "semana", "mes"] as const;
export type PeriodoDoInicio = (typeof PERIODOS_DO_INICIO)[number];

/** O período pedido na URL (`?periodo=`). Valor estranho vira "hoje". */
export function lerPeriodoDoInicio(valor: string | string[] | undefined): PeriodoDoInicio {
  const v = Array.isArray(valor) ? valor[0] : valor;
  return (PERIODOS_DO_INICIO as readonly string[]).includes(v ?? "") ? (v as PeriodoDoInicio) : "hoje";
}

export interface JanelaDoInicio {
  /** Começo do período: meia-noite de hoje, de segunda-feira ou do dia 1, no fuso da empresa. */
  de: Date;
  /** Fim do período inteiro (para o que ainda vai acontecer, como a agenda). */
  fim: Date;
  /** Começo do período anterior: ontem, a segunda-feira passada ou o dia 1 do mês passado. */
  anteriorDe: Date;
  /** Fim da comparação: o mesmo tempo decorrido, contado do começo do período anterior. */
  anteriorAte: Date;
}

/**
 * A janela do período e a de comparação.
 *
 * A comparação é contra o MESMO PONTO do período anterior, não contra o período
 * anterior inteiro: às 10h de hoje, "ontem" é ontem até as 10h. Comparar a
 * manhã de hoje com o dia inteiro de ontem daria queda todo dia.
 */
export function janelaDoInicio(periodo: PeriodoDoInicio, agora: Date, fuso: string): JanelaDoInicio {
  const hoje = limitesDoDia(agora, fuso);
  const DIA = 86_400_000;
  let de = hoje.inicio;
  let fim = hoje.fim;
  let anteriorDe = new Date(de.getTime() - DIA);
  if (periodo === "semana") {
    // Segunda-feira como primeiro dia. `getUTCDay` do dia local (ao meio-dia UTC,
    // para o fuso não trocar o dia): 0 é domingo.
    const diaDaSemana = new Date(`${hoje.diaIso}T12:00:00Z`).getUTCDay();
    const desdeSegunda = (diaDaSemana + 6) % 7;
    de = new Date(hoje.inicio.getTime() - desdeSegunda * DIA);
    fim = new Date(de.getTime() + 7 * DIA);
    anteriorDe = new Date(de.getTime() - 7 * DIA);
  } else if (periodo === "mes") {
    const diaDoMes = Number(hoje.diaIso.slice(8, 10));
    de = new Date(hoje.inicio.getTime() - (diaDoMes - 1) * DIA);
    const [ano, mes] = hoje.diaIso.split("-").map(Number) as [number, number];
    const diasNoMes = new Date(Date.UTC(ano, mes, 0)).getUTCDate();
    fim = new Date(de.getTime() + diasNoMes * DIA);
    const diasNoMesAnterior = new Date(Date.UTC(ano, mes - 1, 0)).getUTCDate();
    anteriorDe = new Date(de.getTime() - diasNoMesAnterior * DIA);
  }
  // O mesmo tempo decorrido, sem passar do começo do período de agora (dia 31
  // contra um mês de 30 dias).
  const decorrido = agora.getTime() - de.getTime();
  const anteriorAte = new Date(Math.min(anteriorDe.getTime() + decorrido, de.getTime()));
  return { de, fim, anteriorDe, anteriorAte };
}

/**
 * A variação em porcentagem inteira contra o período anterior. `null` quando não
 * há base de comparação (anterior zero): "+∞%" não informa nada.
 */
export function variacao(atual: number, anterior: number): number | null {
  if (anterior <= 0) return null;
  return Math.round(((atual - anterior) / anterior) * 100);
}

/** A partir de quanto tempo de espera a conversa entra no selo de alerta. */
export const MINUTOS_DE_ESPERA_LONGA = 60;

export type CanalDaConversa = "whatsapp" | "instagram" | "facebook" | "site" | "email";

export interface ConversaDeHoje {
  id: string;
  status: string;
  is_group: boolean | null;
  channel: string | null;
  last_inbound_at: string | null;
  last_outbound_at: string | null;
  last_message_preview: string | null;
  assigned_to_user_id: string | null;
  assignee_kind: string | null;
  contacts:
    | (NonNullable<ConversaCrua["contacts"]> & { id: string; avatar_storage_path: string | null })
    | null;
}

export interface EsperandoHoje {
  id: string;
  contato: ConversaDeHoje["contacts"];
  canal: string | null;
  previa: string | null;
  desde: string;
}

export interface EtapaDoFunilDeHoje {
  id: string;
  nome: string;
  total: number;
  /** Etapa de ganho: conta os negócios ganhos no mês, não os abertos. */
  ganho: boolean;
}

export interface DadosDeHoje {
  periodo: PeriodoDoInicio;
  novos: { atual: number; anterior: number; falhou: boolean };
  esperando: BlocoDoInicio<EsperandoHoje> & {
    /** Esperando há mais de `MINUTOS_DE_ESPERA_LONGA`. */
    haMaisDeUmaHora: number;
    /** Esperando sem ninguém da equipe como responsável. */
    semResponsavel: number;
  };
  agenda: BlocoDoInicio<{ id: string; titulo: string; inicio: string; status: string }> & {
    /** Compromissos no período escolhido (hoje, semana ou mês). */
    noPeriodo: number;
    /** De hoje, ainda sem confirmação. */
    aConfirmar: number;
  };
  tarefas: DadosDoInicio["tarefas"];
  /** Negócios parados (para o resumo e a porta do Radar). */
  parados: { total: number; falhou: boolean };
  vendido: {
    /** Soma dos negócios ganhos no mês, em centavos, só na moeda da empresa. */
    centavos: number;
    ganhas: number;
    /** Meta do mês em quantidade de vendas ganhas. Meta em dinheiro ainda não existe. */
    alvo: number | null;
    falhou: boolean;
  };
  funil: { nome: string | null; etapas: EtapaDoFunilDeHoje[]; falhou: boolean };
}

const TETO_DE_LEITURA = 5000;

export async function carregarHoje(
  supabase: SupabaseClient,
  ctx: { orgId: string; userId: string; fuso: string; agora: Date; periodo: PeriodoDoInicio; moeda: string },
): Promise<DadosDeHoje> {
  const { orgId, userId, fuso, agora, periodo, moeda } = ctx;
  const hoje = limitesDoDia(agora, fuso);
  const janela = janelaDoInicio(periodo, agora, fuso);
  const mes = janelaDoInicio("mes", agora, fuso);
  const corteParado = new Date(agora.getTime() - DIAS_PARA_PARADO * 86_400_000).toISOString();
  const semPessoal = filtroDeNegocioSemPessoal(await idsDeContatosPessoais(supabase, orgId));

  // Contato novo: gente (não grupo de WhatsApp), não fundido em outro e não
  // pessoal de alguém da equipe.
  const contatosNovos = (de: Date, ate: Date) =>
    supabase
      .from("contacts")
      .select("id", { count: "exact", head: true })
      .eq("organization_id", orgId)
      .eq("kind", "person")
      .eq("is_personal", false)
      .is("is_merged_into", null)
      .gte("created_at", de.toISOString())
      .lt("created_at", ate.toISOString());

  let consultaDeParados = supabase
    .from("crm_leads")
    .select("id", { count: "exact", head: true })
    .eq("organization_id", orgId)
    .eq("status", "open")
    .lt("stage_changed_at", corteParado)
    .or(`last_activity_at.is.null,last_activity_at.lt.${corteParado}`);
  if (semPessoal) consultaDeParados = consultaDeParados.or(semPessoal);

  const [conv, novosAgora, novosAntes, agendaDeHoje, agendaDoPeriodo, tarefas, parados, metas, ganhos, funis] = await Promise.all([
    supabase
      .from("conversations")
      .select(
        "id, status, is_group, channel, last_inbound_at, last_outbound_at, last_message_preview, assigned_to_user_id, assignee_kind, contacts(id, name, display_name, phone_number, address_book_name, avatar_storage_path)",
      )
      .eq("organization_id", orgId)
      .in("status", ["open", "claimed"])
      .order("last_message_at", { ascending: false })
      .limit(200),
    contatosNovos(janela.de, agora),
    contatosNovos(janela.anteriorDe, janela.anteriorAte),
    supabase
      .from("calendar_appointments")
      .select("id, title, starts_at, status", { count: "exact" })
      .eq("organization_id", orgId)
      .neq("status", "cancelled")
      .gte("starts_at", hoje.inicio.toISOString())
      .lt("starts_at", hoje.fim.toISOString())
      .order("starts_at", { ascending: true })
      .limit(8),
    supabase
      .from("calendar_appointments")
      .select("id", { count: "exact", head: true })
      .eq("organization_id", orgId)
      .neq("status", "cancelled")
      .gte("starts_at", janela.de.toISOString())
      .lt("starts_at", janela.fim.toISOString()),
    supabase
      .from("crm_tasks")
      .select("id, title, due_date", { count: "exact" })
      .eq("organization_id", orgId)
      .in("status", ["pending", "in_progress"])
      .or(`assigned_to.eq.${userId},assigned_to.is.null`)
      .lt("due_date", hoje.fim.toISOString())
      .order("due_date", { ascending: true })
      .limit(LIMITE_POR_BLOCO),
    consultaDeParados,
    supabase
      .from("crm_metas")
      .select("alvo")
      .eq("organization_id", orgId)
      .eq("indicador", "vendas_ganhas")
      .eq("periodo", `${hoje.diaIso.slice(0, 7)}-01`),
    supabase
      .from("crm_leads")
      .select("pipeline_id, value_cents, currency")
      .eq("organization_id", orgId)
      .eq("status", "won")
      .gte("closed_at", mes.de.toISOString())
      .limit(TETO_DE_LEITURA),
    supabase
      .from("crm_pipelines")
      .select("id, name, is_default, position")
      .eq("organization_id", orgId)
      .eq("is_archived", false)
      .order("position", { ascending: true }),
  ]);

  // O funil da tela: o padrão da empresa, senão o primeiro.
  const funil = ((funis.data ?? []) as { id: string; name: string; is_default: boolean }[]);
  const doInicio = funil.find((f) => f.is_default) ?? funil[0] ?? null;
  let etapas: EtapaDoFunilDeHoje[] = [];
  let funilFalhou = !!funis.error;
  if (doInicio) {
    let abertosDoFunil = supabase
      .from("crm_leads")
      .select("stage_id")
      .eq("organization_id", orgId)
      .eq("pipeline_id", doInicio.id)
      .eq("status", "open");
    if (semPessoal) abertosDoFunil = abertosDoFunil.or(semPessoal);
    const [st, abertos] = await Promise.all([
      supabase
        .from("crm_stages")
        .select("id, name, position, is_won, is_lost")
        .eq("pipeline_id", doInicio.id)
        .eq("is_archived", false)
        .order("position", { ascending: true }),
      abertosDoFunil.limit(TETO_DE_LEITURA),
    ]);
    funilFalhou = funilFalhou || !!st.error || !!abertos.error;
    const porEtapa = new Map<string, number>();
    for (const l of (abertos.data ?? []) as { stage_id: string | null }[]) {
      if (l.stage_id) porEtapa.set(l.stage_id, (porEtapa.get(l.stage_id) ?? 0) + 1);
    }
    const ganhosDoFunil = ((ganhos.data ?? []) as { pipeline_id: string | null }[]).filter((g) => g.pipeline_id === doInicio.id).length;
    etapas = ((st.data ?? []) as { id: string; name: string; is_won: boolean | null; is_lost: boolean | null }[])
      // A etapa de perda não é passo do funil: fica de fora.
      .filter((e) => !e.is_lost)
      .map((e) => ({ id: e.id, nome: e.name, total: e.is_won ? ganhosDoFunil : (porEtapa.get(e.id) ?? 0), ganho: !!e.is_won }));
  }

  const esperando = conv.error ? null : (esperandoResposta((conv.data ?? []) as unknown as ConversaCrua[]) as unknown as ConversaDeHoje[]);
  const corteDaEspera = new Date(agora.getTime() - MINUTOS_DE_ESPERA_LONGA * 60_000).toISOString();
  const alvos = (metas.data ?? []).map((m) => Number(m.alvo)).filter((n) => Number.isFinite(n));
  const vendas = (ganhos.data ?? []) as { value_cents: number | string | null; currency: string | null }[];
  const itensDaAgenda = (agendaDeHoje.data ?? []) as { id: string; title: string; starts_at: string; status: string }[];

  return {
    periodo,
    novos: { atual: novosAgora.count ?? 0, anterior: novosAntes.count ?? 0, falhou: !!novosAgora.error || !!novosAntes.error },
    esperando: esperando
      ? {
          total: esperando.length,
          itens: esperando.slice(0, LIMITE_POR_BLOCO).map((c) => ({
            id: c.id,
            contato: c.contacts,
            canal: c.channel,
            previa: c.last_message_preview,
            desde: c.last_inbound_at!,
          })),
          falhou: false,
          haMaisDeUmaHora: esperando.filter((c) => c.last_inbound_at! < corteDaEspera).length,
          semResponsavel: esperando.filter((c) => !c.assigned_to_user_id && c.assignee_kind !== "ai").length,
        }
      : { ...vazio<EsperandoHoje>(), haMaisDeUmaHora: 0, semResponsavel: 0 },
    agenda: agendaDeHoje.error
      ? { ...vazio(), noPeriodo: 0, aConfirmar: 0 }
      : {
          total: agendaDeHoje.count ?? 0,
          itens: itensDaAgenda.map((a) => ({ id: a.id, titulo: a.title, inicio: a.starts_at, status: a.status })),
          falhou: false,
          noPeriodo: periodo === "hoje" ? (agendaDeHoje.count ?? 0) : (agendaDoPeriodo.count ?? 0),
          aConfirmar: itensDaAgenda.filter((a) => a.status === "pending").length,
        },
    tarefas: tarefas.error
      ? vazio()
      : {
          total: tarefas.count ?? 0,
          itens: (tarefas.data ?? []).map((x) => ({
            id: x.id,
            titulo: x.title,
            prazo: x.due_date,
            atrasada: !!x.due_date && new Date(x.due_date) < hoje.inicio,
          })),
          falhou: false,
        },
    parados: { total: parados.count ?? 0, falhou: !!parados.error },
    vendido: {
      // Só a moeda da empresa entra na soma: somar real com dólar daria um
      // número que não é de nenhuma das duas.
      centavos: vendas
        .filter((v) => (v.currency || moeda) === moeda)
        .reduce((s, v) => s + (Number(v.value_cents) || 0), 0),
      ganhas: vendas.length,
      alvo: alvos.length > 0 ? alvos.reduce((s, n) => s + n, 0) : null,
      falhou: !!ganhos.error || !!metas.error,
    },
    funil: { nome: doInicio?.name ?? null, etapas, falhou: funilFalhou },
  };
}
