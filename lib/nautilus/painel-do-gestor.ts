/**
 * NAUTILUS 6.8: O PAINEL DO GESTOR.
 *
 * A tela do dono da empresa: agenda marcada e realizada, faltas, funil por
 * etapa, quem está esperando resposta e o resultado de cada pessoa da equipe,
 * em Hoje, Esta semana ou 30 dias. O Início continua sendo o dia de quem está
 * logado; o Desempenho continua sendo a análise de 30 dias. Este painel é a
 * equipe inteira, no recorte em que o gestor cobra.
 *
 * Tudo é lido com o cliente de quem abriu a tela (gerente para cima): a RLS
 * decide o que ele alcança, e cada bloco que falha vira aviso só nele. As
 * contas de agenda e de período são puras e moram aqui para o teste medir sem
 * banco.
 */
import type { SupabaseClient } from "@supabase/supabase-js";

import { esperandoResposta, limitesDoDia, type ConversaCrua } from "@/lib/nautilus/inicio";
import { isoLocalComOffset } from "@/lib/tempo/agora";

export const PERIODOS_DO_PAINEL = ["hoje", "semana", "30dias"] as const;
export type PeriodoDoPainel = (typeof PERIODOS_DO_PAINEL)[number];

/** Teto de linhas por leitura. Passou disso, a tela avisa que o número foi cortado. */
export const TETO_DE_LINHAS = 5000;
const DIA_MS = 86_400_000;

export interface JanelaDoPainel {
  /** Começo do período (meia-noite local, ou agora menos 30 dias). */
  de: Date;
  /** Fim do que já aconteceu: sempre agora. */
  ate: Date;
  /** Fim da agenda do período: o fim do dia, o fim da semana, ou daqui a 30 dias. */
  ateAgenda: Date;
  /** O dia de hoje no fuso da empresa, para a agenda da equipe. */
  hoje: { inicio: Date; fim: Date };
}

/** Meia-noite de um dia local (`AAAA-MM-DD`) no fuso, com o deslocamento daquele dia. */
function meiaNoiteLocal(diaIso: string, fuso: string): Date {
  const offset = isoLocalComOffset(new Date(`${diaIso}T12:00:00Z`), fuso).slice(19);
  return new Date(`${diaIso}T00:00:00${offset}`);
}

function somarDias(diaIso: string, dias: number): string {
  return new Date(Date.parse(`${diaIso}T12:00:00Z`) + dias * DIA_MS).toISOString().slice(0, 10);
}

/**
 * A janela de cada período, no fuso da empresa. A semana começa na segunda,
 * como no calendário de quem trabalha, e a agenda dela vai até domingo.
 */
export function janelaDoPeriodo(periodo: PeriodoDoPainel, agora: Date, fuso: string): JanelaDoPainel {
  const { inicio, fim, diaIso } = limitesDoDia(agora, fuso);
  const hoje = { inicio, fim };
  if (periodo === "hoje") return { de: inicio, ate: agora, ateAgenda: fim, hoje };
  if (periodo === "semana") {
    const diaDaSemana = new Date(`${diaIso}T12:00:00Z`).getUTCDay(); // 0 = domingo
    const segunda = somarDias(diaIso, -((diaDaSemana + 6) % 7));
    return {
      de: meiaNoiteLocal(segunda, fuso),
      ate: agora,
      ateAgenda: meiaNoiteLocal(somarDias(segunda, 7), fuso),
      hoje,
    };
  }
  // Nos 30 dias, o que já passou é dos últimos 30, e o que está por vir, dos próximos 30.
  return { de: new Date(agora.getTime() - 30 * DIA_MS), ate: agora, ateAgenda: new Date(agora.getTime() + 30 * DIA_MS), hoje };
}

/** Segunda a sexta, num dia local `AAAA-MM-DD`. */
function ehDiaUtil(diaIso: string): boolean {
  const d = new Date(`${diaIso}T12:00:00Z`).getUTCDay();
  return d >= 1 && d <= 5;
}

/**
 * Quantos dias úteis (segunda a sexta) do período já começaram, hoje incluído.
 * É o multiplicador da meta de agendas: a semana na quarta conta 3, e o sábado
 * não tem meta. Feriado conta como dia útil (o produto não tem calendário de
 * feriados).
 */
export function diasUteisAteHoje(periodo: PeriodoDoPainel, agora: Date, fuso: string): number {
  const { diaIso } = limitesDoDia(agora, fuso);
  const dias =
    periodo === "hoje" ? 1 : periodo === "semana" ? ((new Date(`${diaIso}T12:00:00Z`).getUTCDay() + 6) % 7) + 1 : 30;
  let uteis = 0;
  for (let i = 0; i < dias; i++) if (ehDiaUtil(somarDias(diaIso, -i))) uteis += 1;
  return uteis;
}

export interface MetaDeAgendas {
  /** Agendas por dia útil; `null` sem meta definida. */
  porDia: number | null;
  diasUteis: number;
  /** `porDia × diasUteis`; `null` sem meta. */
  alvo: number | null;
}

export function metaDeAgendas(porDia: number | null, diasUteis: number): MetaDeAgendas {
  return { porDia, diasUteis, alvo: porDia === null ? null : porDia * diasUteis };
}

export function lerPeriodo(valor: string | undefined): PeriodoDoPainel {
  return (PERIODOS_DO_PAINEL as readonly string[]).includes(valor ?? "") ? (valor as PeriodoDoPainel) : "hoje";
}

// ─── Agenda ─────────────────────────────────────────────────────────────────

export interface CompromissoCru {
  id: string;
  status: string;
  starts_at: string;
  ends_at: string;
  created_at: string;
  created_by_kind: string;
  created_by_user_id: string | null;
  owner_user_id: string | null;
  source: string;
  rescheduled_from_id: string | null;
}

export interface ContagemDaAgenda {
  aAcontecer: number;
  realizadas: number;
  faltas: number;
  /** Já terminou e ninguém registrou se a pessoa veio. */
  semRegistro: number;
}

export interface ResumoDaAgenda extends ContagemDaAgenda {
  marcadas: { total: number; equipe: number; ia: number; cliente: number };
  /** Realizadas sobre realizadas mais faltas; `null` sem nenhum desfecho registrado. */
  comparecimento: number | null;
  /** Agendas marcadas por cada pessoa da equipe no período. */
  marcadasPor: Map<string, number>;
  /** Desfecho da agenda do período por responsável (`null` = sem responsável). */
  porResponsavel: Map<string | null, ContagemDaAgenda>;
}

const zerada = (): ContagemDaAgenda => ({ aAcontecer: 0, realizadas: 0, faltas: 0, semRegistro: 0 });

/** Em que balde cai um compromisso, ou `null` quando cancelado. */
export function situacaoDoCompromisso(c: Pick<CompromissoCru, "status" | "ends_at">, agora: Date): keyof ContagemDaAgenda | null {
  if (c.status === "completed") return "realizadas";
  if (c.status === "no_show") return "faltas";
  if (c.status === "pending" || c.status === "confirmed") {
    return new Date(c.ends_at).getTime() <= agora.getTime() ? "semRegistro" : "aAcontecer";
  }
  return null;
}

/**
 * Compromisso que conta como "marcado": nasceu no período, por alguém da
 * equipe, pela IA ou pelo cliente na página pública. Fica de fora o que veio
 * do espelho do Google (já existia lá fora) e o que nasceu de remarcação
 * automática (é o mesmo compromisso de antes).
 */
export function contaComoMarcada(c: CompromissoCru, de: Date, ate: Date): boolean {
  const criado = new Date(c.created_at).getTime();
  return (
    criado >= de.getTime() &&
    criado < ate.getTime() &&
    c.source !== "google_sync" &&
    c.created_by_kind !== "sync" &&
    !c.rescheduled_from_id
  );
}

export function resumirAgenda(
  compromissos: readonly CompromissoCru[],
  janela: { de: Date; ate: Date; ateAgenda: Date },
  agora: Date,
): ResumoDaAgenda {
  const resumo: ResumoDaAgenda = {
    ...zerada(),
    marcadas: { total: 0, equipe: 0, ia: 0, cliente: 0 },
    comparecimento: null,
    marcadasPor: new Map(),
    porResponsavel: new Map(),
  };
  for (const c of compromissos) {
    if (contaComoMarcada(c, janela.de, janela.ate)) {
      resumo.marcadas.total += 1;
      if (c.created_by_kind === "ai") resumo.marcadas.ia += 1;
      else if (c.created_by_kind === "contact" || c.source === "public_page") resumo.marcadas.cliente += 1;
      else resumo.marcadas.equipe += 1;
      if (c.created_by_kind === "user" && c.created_by_user_id) {
        resumo.marcadasPor.set(c.created_by_user_id, (resumo.marcadasPor.get(c.created_by_user_id) ?? 0) + 1);
      }
    }
    const inicio = new Date(c.starts_at).getTime();
    if (inicio < janela.de.getTime() || inicio >= janela.ateAgenda.getTime()) continue;
    const balde = situacaoDoCompromisso(c, agora);
    if (!balde) continue;
    resumo[balde] += 1;
    const doDono = resumo.porResponsavel.get(c.owner_user_id) ?? zerada();
    doDono[balde] += 1;
    resumo.porResponsavel.set(c.owner_user_id, doDono);
  }
  const comDesfecho = resumo.realizadas + resumo.faltas;
  resumo.comparecimento = comDesfecho > 0 ? resumo.realizadas / comDesfecho : null;
  return resumo;
}

// ─── Funil ──────────────────────────────────────────────────────────────────

export interface FunilDoPainel {
  funis: { id: string; nome: string }[];
  escolhido: string | null;
  etapas: { id: string; nome: string; abertos: number; ganho: boolean; perdido: boolean }[];
}

/** O funil escolhido pela URL, senão o padrão, senão o primeiro. */
export function escolherFunil(
  funis: readonly { id: string; is_default: boolean }[],
  pedido: string | undefined,
): string | null {
  if (pedido && funis.some((f) => f.id === pedido)) return pedido;
  return funis.find((f) => f.is_default)?.id ?? funis[0]?.id ?? null;
}

// ─── Equipe ─────────────────────────────────────────────────────────────────

export interface LinhaDaEquipe {
  /** `null` na linha da IA. */
  userId: string | null;
  nome: string;
  marcou: number;
  agenda: ContagemDaAgenda;
  conversas: number | null;
  primeiraRespostaMediana: number | null;
  ganhos: number;
  perdidos: number | null;
  valorGanhoCentavos: number;
}

interface AtendenteDaConta {
  user_id: string;
  won: number;
  lost: number;
  conversations_handled: number;
  median_first_response_seconds: number | null;
}

export interface VendaCrua {
  owner_user_id: string | null;
  owner_agent_id: string | null;
  owner_kind: string | null;
  value_cents: number | null;
  currency: string | null;
}

export interface Vendas {
  total: number;
  /** Soma por moeda, em centavos. */
  valorPorMoeda: Map<string, number>;
}

export function somarVendas(vendas: readonly VendaCrua[], moedaPadrao: string): Vendas {
  const valorPorMoeda = new Map<string, number>();
  for (const v of vendas) {
    if (!v.value_cents) continue;
    const moeda = v.currency || moedaPadrao;
    valorPorMoeda.set(moeda, (valorPorMoeda.get(moeda) ?? 0) + v.value_cents);
  }
  return { total: vendas.length, valorPorMoeda };
}

const vendaDaIa = (v: VendaCrua) => !v.owner_user_id && (v.owner_kind === "ai" || !!v.owner_agent_id);

/**
 * Uma linha por pessoa da equipe, na ordem de quem mais vendeu, mais a linha da
 * IA quando ela marcou agenda ou é dona de negócio ganho. Quem não teve nada no
 * período aparece zerado: o gestor precisa ver quem ficou parado também.
 */
export function montarEquipe(entrada: {
  membros: readonly { userId: string; nome: string }[];
  agenda: ResumoDaAgenda;
  atendentes: readonly AtendenteDaConta[] | null;
  vendas: readonly VendaCrua[];
  moeda: string;
  nomeDaIa: string;
}): LinhaDaEquipe[] {
  const { membros, agenda, atendentes, vendas, moeda, nomeDaIa } = entrada;
  const porAtendente = new Map((atendentes ?? []).map((a) => [a.user_id, a]));
  const valorDe = (lista: readonly VendaCrua[]) =>
    lista.reduce((s, v) => s + ((v.currency || moeda) === moeda ? (v.value_cents ?? 0) : 0), 0);

  const ids = new Set<string>(membros.map((m) => m.userId));
  for (const id of porAtendente.keys()) ids.add(id);
  for (const id of agenda.marcadasPor.keys()) ids.add(id);
  for (const id of agenda.porResponsavel.keys()) if (id) ids.add(id);
  for (const v of vendas) if (v.owner_user_id) ids.add(v.owner_user_id);
  const nomes = new Map(membros.map((m) => [m.userId, m.nome]));

  const linhas: LinhaDaEquipe[] = [...ids].map((userId) => {
    const a = porAtendente.get(userId);
    const minhas = vendas.filter((v) => v.owner_user_id === userId);
    return {
      userId,
      nome: nomes.get(userId) ?? "",
      marcou: agenda.marcadasPor.get(userId) ?? 0,
      agenda: agenda.porResponsavel.get(userId) ?? zerada(),
      conversas: atendentes ? (a?.conversations_handled ?? 0) : null,
      primeiraRespostaMediana: a?.median_first_response_seconds ?? null,
      // A venda lida na tabela vale mais que a da conta: é a mesma régua do valor.
      ganhos: minhas.length,
      perdidos: atendentes ? (a?.lost ?? 0) : null,
      valorGanhoCentavos: valorDe(minhas),
    };
  });
  linhas.sort((x, y) => y.ganhos - x.ganhos || y.valorGanhoCentavos - x.valorGanhoCentavos || x.nome.localeCompare(y.nome));

  const daIa = vendas.filter(vendaDaIa);
  if (agenda.marcadas.ia > 0 || daIa.length > 0) {
    linhas.push({
      userId: null,
      nome: nomeDaIa,
      marcou: agenda.marcadas.ia,
      agenda: zerada(),
      conversas: null,
      primeiraRespostaMediana: null,
      ganhos: daIa.length,
      perdidos: null,
      valorGanhoCentavos: valorDe(daIa),
    });
  }
  return linhas;
}

// ─── Leitura ────────────────────────────────────────────────────────────────

export interface Bloco<T> {
  falhou: boolean;
  dados: T | null;
}

export interface DadosDoPainel {
  janela: JanelaDoPainel;
  agenda: Bloco<ResumoDaAgenda & { cortado: boolean }>;
  agendaDeHoje: Bloco<ResumoDaAgenda>;
  negociosNovos: Bloco<number>;
  vendas: Bloco<Vendas & { cortado: boolean }>;
  esperando: Bloco<{ total: number; desde: string | null }>;
  funil: Bloco<FunilDoPainel>;
  equipe: Bloco<LinhaDaEquipe[]>;
  metaDeAgendas: Bloco<MetaDeAgendas>;
}

const ok = <T>(dados: T): Bloco<T> => ({ falhou: false, dados });
const falha = <T>(): Bloco<T> => ({ falhou: true, dados: null });

const CAMPOS_DO_COMPROMISSO =
  "id, status, starts_at, ends_at, created_at, created_by_kind, created_by_user_id, owner_user_id, source, rescheduled_from_id";

export async function carregarPainel(
  supabase: SupabaseClient,
  ctx: {
    orgId: string;
    fuso: string;
    agora: Date;
    periodo: PeriodoDoPainel;
    funilPedido?: string;
    moeda: string;
    nomeDaIa: string;
    /** Nome de cada pessoa; quem chama decide de onde vem (o perfil fica fora da RLS). */
    nomesDaEquipe: (ids: string[]) => Promise<Map<string, string>>;
  },
): Promise<DadosDoPainel> {
  const { orgId, fuso, agora, periodo } = ctx;
  const janela = janelaDoPeriodo(periodo, agora, fuso);
  const inicioDaAgenda = new Date(Math.min(janela.de.getTime(), janela.hoje.inicio.getTime()));
  const fimDaAgenda = new Date(Math.max(janela.ateAgenda.getTime(), janela.hoje.fim.getTime()));

  // A meta de agendas vale do mês gravado em diante: a mais recente que não é do futuro.
  const primeiroDoMes = `${limitesDoDia(agora, fuso).diaIso.slice(0, 7)}-01`;
  const [porHorario, porCriacao, novos, ganhas, conversas, funis, conta, membros, meta] = await Promise.all([
    supabase
      .from("calendar_appointments")
      .select(CAMPOS_DO_COMPROMISSO)
      .eq("organization_id", orgId)
      .gte("starts_at", inicioDaAgenda.toISOString())
      .lt("starts_at", fimDaAgenda.toISOString())
      .limit(TETO_DE_LINHAS),
    supabase
      .from("calendar_appointments")
      .select(CAMPOS_DO_COMPROMISSO)
      .eq("organization_id", orgId)
      .gte("created_at", janela.de.toISOString())
      .lt("created_at", janela.ate.toISOString())
      .limit(TETO_DE_LINHAS),
    supabase
      .from("crm_leads")
      .select("id", { count: "exact", head: true })
      .eq("organization_id", orgId)
      .gte("created_at", janela.de.toISOString())
      .lt("created_at", janela.ate.toISOString()),
    supabase
      .from("crm_leads")
      .select("owner_user_id, owner_agent_id, owner_kind, value_cents, currency")
      .eq("organization_id", orgId)
      .eq("status", "won")
      .gte("closed_at", janela.de.toISOString())
      .lt("closed_at", janela.ate.toISOString())
      .limit(TETO_DE_LINHAS),
    supabase
      .from("conversations")
      // Sem o contato: o painel só conta quem espera e desde quando.
      .select("id, status, is_group, last_inbound_at, last_outbound_at")
      .eq("organization_id", orgId)
      .in("status", ["open", "claimed"])
      .order("last_message_at", { ascending: false })
      .limit(500),
    supabase
      .from("crm_pipelines")
      .select("id, name, is_default, position")
      .eq("organization_id", orgId)
      .eq("is_archived", false)
      .order("position", { ascending: true }),
    supabase.rpc("fn_attendant_metrics", {
      p_org: orgId,
      p_from: janela.de.toISOString(),
      p_to: janela.ate.toISOString(),
    }),
    supabase
      .from("user_organizations")
      .select("user_id, role, invited_at, accepted_at")
      .eq("organization_id", orgId)
      .is("revoked_at", null),
    supabase
      .from("crm_metas")
      .select("alvo")
      .eq("organization_id", orgId)
      .eq("indicador", "agendas_por_dia_util")
      .is("pipeline_id", null)
      .lte("periodo", primeiroDoMes)
      .order("periodo", { ascending: false })
      .limit(1)
      .maybeSingle(),
  ]);

  // Agenda: as duas leituras se juntam pelo id (um compromisso marcado hoje
  // para hoje vem nas duas).
  const agendaFalhou = !!porHorario.error || !!porCriacao.error;
  const compromissos = new Map<string, CompromissoCru>();
  for (const c of [...(porHorario.data ?? []), ...(porCriacao.data ?? [])] as CompromissoCru[]) compromissos.set(c.id, c);
  const lista = [...compromissos.values()];
  const resumo = agendaFalhou ? null : resumirAgenda(lista, janela, agora);
  const cortado =
    (porHorario.data?.length ?? 0) >= TETO_DE_LINHAS || (porCriacao.data?.length ?? 0) >= TETO_DE_LINHAS;

  const vendasCruas = (ganhas.data ?? []) as VendaCrua[];
  const esperandoAgora = conversas.error ? null : esperandoResposta(((conversas.data ?? []) as Omit<ConversaCrua, "contacts">[]).map((c) => ({ ...c, contacts: null })));

  // Funil: as etapas do funil escolhido, com a contagem de abertos que a conta
  // do Desempenho já faz para todas as etapas da empresa.
  let funil: Bloco<FunilDoPainel> = falha();
  const contaOk = !conta.error && conta.data;
  const funilDaConta = contaOk
    ? ((conta.data as { funnel?: { stage_id: string; count: number }[] }).funnel ?? [])
    : null;
  if (!funis.error && funilDaConta) {
    const escolhido = escolherFunil(funis.data ?? [], ctx.funilPedido);
    const etapas = escolhido
      ? await supabase
          .from("crm_stages")
          .select("id, name, position, is_won, is_lost")
          .eq("organization_id", orgId)
          .eq("pipeline_id", escolhido)
          .eq("is_archived", false)
          .order("position", { ascending: true })
      : { data: [], error: null };
    if (!etapas.error) {
      const abertos = new Map(funilDaConta.map((f) => [f.stage_id, f.count]));
      funil = ok({
        funis: (funis.data ?? []).map((f) => ({ id: f.id, nome: f.name })),
        escolhido,
        etapas: (etapas.data ?? []).map((e) => ({
          id: e.id,
          nome: e.name,
          abertos: abertos.get(e.id) ?? 0,
          ganho: e.is_won,
          perdido: e.is_lost,
        })),
      });
    }
  }

  // Equipe: quem tem acesso e atende (leitor fica de fora), com o nome.
  let equipe: Bloco<LinhaDaEquipe[]> = falha();
  if (resumo && !ganhas.error && !membros.error) {
    const atendentes = contaOk
      ? ((conta.data as { attendants?: AtendenteDaConta[] }).attendants ?? [])
      : null;
    // Convite ainda não aceito não é equipe: a pessoa nem entrou.
    const ids = new Set(
      (membros.data ?? [])
        .filter((m) => m.role !== "viewer" && !(m.invited_at && !m.accepted_at))
        .map((m) => m.user_id as string),
    );
    for (const a of atendentes ?? []) ids.add(a.user_id);
    const nomes = await ctx.nomesDaEquipe([...ids]).catch(() => new Map<string, string>());
    equipe = ok(
      montarEquipe({
        membros: [...ids].map((userId) => ({ userId, nome: nomes.get(userId) ?? "" })),
        agenda: resumo,
        atendentes,
        vendas: vendasCruas,
        moeda: ctx.moeda,
        nomeDaIa: ctx.nomeDaIa,
      }),
    );
  }

  return {
    janela,
    agenda: resumo ? ok({ ...resumo, cortado }) : falha(),
    agendaDeHoje: agendaFalhou
      ? falha()
      : ok(resumirAgenda(lista, { de: janela.hoje.inicio, ate: janela.hoje.inicio, ateAgenda: janela.hoje.fim }, agora)),
    negociosNovos: novos.error ? falha() : ok(novos.count ?? 0),
    vendas: ganhas.error
      ? falha()
      : ok({ ...somarVendas(vendasCruas, ctx.moeda), cortado: vendasCruas.length >= TETO_DE_LINHAS }),
    esperando: esperandoAgora
      ? ok({ total: esperandoAgora.length, desde: esperandoAgora[0]?.last_inbound_at ?? null })
      : falha(),
    funil,
    equipe,
    metaDeAgendas: meta.error
      ? falha()
      : ok(
          metaDeAgendas(
            ((meta.data as { alvo?: number } | null)?.alvo ?? null) as number | null,
            diasUteisAteHoje(periodo, agora, fuso),
          ),
        ),
  };
}
