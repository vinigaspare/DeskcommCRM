/**
 * NAUTILUS (6.6, parte 2): a rodada das campanhas de ligação da IA.
 *
 * Roda no cron `ligacao-ia`, antes da fila. Para cada campanha rodando:
 *
 * 1. Lê como terminaram as ligações dos contatos em ligação. Quem não atendeu
 *    (ou a ligação falhou) volta para a fila depois do intervalo, até o máximo
 *    de tentativas; quem conversou fica concluído com o resultado.
 * 2. Libera ligações novas até o limite de `simultaneas` em andamento, pela
 *    mesma `pedirLigacaoDaIa` do botão "IA liga": a regra de quem pode receber
 *    ligação, o horário da empresa e o limite do dia continuam valendo.
 * 3. Sem ninguém pendente nem em ligação, a campanha conclui.
 *
 * A campanha nunca disca: quem disca é a fila, logo depois, no mesmo cron.
 */
import type { SupabaseClient } from "@supabase/supabase-js";

import { logger } from "@/lib/logger";
import { fusoUtilizavel } from "@/lib/tempo/fusos";
import { janelaSchema } from "@/lib/voice/ligacao-ia/config";
import { dentroDoHorario, proximoHorarioPermitido } from "@/lib/voice/ligacao-ia/horario";
import { lerMetadadoDaLigacaoIa, type MotivoDaLigacao } from "@/lib/voice/ligacao-ia/missao";
import { pedirLigacaoDaIa } from "@/lib/voice/ligacao-ia/pedir";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Admin = SupabaseClient<any>;

/** Recusas que passam com o tempo: o contato volta para a fila. */
const RECUSAS_QUE_ESPERAM = new Set(["limite_do_dia", "sem_horario"]);
/** Resultados sem conversa: esgotadas as tentativas, o contato fica "sem resposta". */
const SEM_CONVERSA = new Set(["nao_atendeu", "falhou"]);
const ESPERA_DO_LIMITE_DO_DIA_MS = 6 * 60 * 60_000;

interface Campanha {
  id: string;
  organization_id: string;
  motivo: MotivoDaLigacao;
  simultaneas: number;
  tentativas_max: number;
  intervalo_minutos: number;
  /** Minutos até tentar de novo, por resultado. Fora do mapa, o contato encerra. */
  repeticao: Record<string, number> | null;
  /** Horário da campanha, no formato do horário da empresa. Vazio: o da empresa. */
  janela: unknown;
  /** O recado da equipe para a IA, em cada ligação da campanha. */
  instrucoes?: string | null;
}

interface ContatoDaCampanha {
  id: string;
  lead_id: string;
  situacao: string;
  tentativas: number;
  ultima_ligacao_id: string | null;
}

export interface ResumoDaRodadaDeCampanhas {
  campanhas: number;
  liberadas: number;
  concluidos: number;
  devolvidos: number;
  campanhasConcluidas: number;
}

export async function rodarCampanhasDeLigacao(admin: Admin, deps: { agora: Date; organizacoes?: readonly string[] }): Promise<ResumoDaRodadaDeCampanhas> {
  const r: ResumoDaRodadaDeCampanhas = { campanhas: 0, liberadas: 0, concluidos: 0, devolvidos: 0, campanhasConcluidas: 0 };
  if (deps.organizacoes && deps.organizacoes.length === 0) return r;
  let consulta = admin
    .from("voice_call_campaigns")
    .select("id, organization_id, motivo, simultaneas, tentativas_max, intervalo_minutos, repeticao, janela, instrucoes")
    .eq("situacao", "rodando");
  if (deps.organizacoes) consulta = consulta.in("organization_id", [...deps.organizacoes]);
  const { data, error } = await consulta.order("iniciada_em", { ascending: true }).limit(50);
  if (error) throw new Error(`campanhas de ligação: ${error.message}`);

  for (const c of (data ?? []) as Campanha[]) {
    r.campanhas += 1;
    try {
      await rodarUmaCampanha(admin, c, deps.agora, r);
    } catch (err) {
      logger.error("[campanha-de-ligacao] rodada falhou", { campanha_id: c.id, error: err instanceof Error ? err.message : String(err) });
    }
  }
  return r;
}

async function atualizarContato(admin: Admin, c: Campanha, id: string, campos: Record<string, unknown>, agora: Date) {
  await admin
    .from("voice_call_campaign_contacts")
    .update({ ...campos, atualizada_em: agora.toISOString() })
    .eq("organization_id", c.organization_id)
    .eq("id", id);
}

async function rodarUmaCampanha(admin: Admin, c: Campanha, agora: Date, r: ResumoDaRodadaDeCampanhas) {
  // 1. Como terminaram as ligações em andamento.
  const { data: emLigacao } = await admin
    .from("voice_call_campaign_contacts")
    .select("id, lead_id, situacao, tentativas, ultima_ligacao_id")
    .eq("organization_id", c.organization_id)
    .eq("campanha_id", c.id)
    .eq("situacao", "em_ligacao");
  const ativos = (emLigacao ?? []) as ContatoDaCampanha[];
  const ids = ativos.map((a) => a.ultima_ligacao_id).filter((x): x is string => Boolean(x));
  const { data: ligacoes } = ids.length
    ? await admin.from("voice_calls").select("id, status, metadata").eq("organization_id", c.organization_id).in("id", ids)
    : { data: [] };
  const porId = new Map(((ligacoes ?? []) as Array<{ id: string; status: string; metadata: Record<string, unknown> | null }>).map((l) => [l.id, l]));

  let emAndamento = 0;
  for (const a of ativos) {
    const l = a.ultima_ligacao_id ? porId.get(a.ultima_ligacao_id) : undefined;
    if (l && l.status !== "ended") {
      emAndamento += 1;
      continue;
    }
    const meta = lerMetadadoDaLigacaoIa(l?.metadata ?? null);
    const resultado = meta?.resultado ?? "falhou";
    if (resultado === "recusada") {
      const motivo = meta?.motivo_da_recusa ?? null;
      if (motivo && RECUSAS_QUE_ESPERAM.has(motivo)) {
        await atualizarContato(admin, c, a.id, { situacao: "pendente", proxima_em: new Date(agora.getTime() + ESPERA_DO_LIMITE_DO_DIA_MS).toISOString() }, agora);
        r.devolvidos += 1;
      } else {
        await atualizarContato(admin, c, a.id, { situacao: "recusado", resultado, motivo_da_recusa: motivo }, agora);
        r.concluidos += 1;
      }
      continue;
    }
    const minutos = minutosAteRepetir(c, resultado);
    if (minutos !== null && a.tentativas < c.tentativas_max) {
      await atualizarContato(
        admin,
        c,
        a.id,
        { situacao: "pendente", resultado, proxima_em: new Date(agora.getTime() + minutos * 60_000).toISOString() },
        agora,
      );
      r.devolvidos += 1;
      continue;
    }
    await atualizarContato(admin, c, a.id, { situacao: SEM_CONVERSA.has(resultado) ? "esgotado" : "concluido", resultado }, agora);
    r.concluidos += 1;
  }

  // 2. Libera ligações novas até o limite, dentro do horário da campanha.
  const livres = Math.max(0, c.simultaneas - emAndamento);
  const foraDoHorario = livres > 0 ? await foraDoHorarioDaCampanha(admin, c, agora) : null;
  if (foraDoHorario) {
    // Quem estava na vez espera a próxima abertura da campanha.
    if (foraDoHorario.proxima) {
      await admin
        .from("voice_call_campaign_contacts")
        .update({ proxima_em: foraDoHorario.proxima.toISOString(), atualizada_em: agora.toISOString() })
        .eq("organization_id", c.organization_id)
        .eq("campanha_id", c.id)
        .eq("situacao", "pendente")
        .lte("proxima_em", agora.toISOString());
    }
  } else if (livres > 0) {
    const { data: pendentes } = await admin
      .from("voice_call_campaign_contacts")
      .select("id, lead_id, situacao, tentativas, ultima_ligacao_id")
      .eq("organization_id", c.organization_id)
      .eq("campanha_id", c.id)
      .eq("situacao", "pendente")
      .lte("proxima_em", agora.toISOString())
      .order("proxima_em", { ascending: true })
      .limit(livres);
    for (const p of (pendentes ?? []) as ContatoDaCampanha[]) {
      const pedido = await pedirLigacaoDaIa(admin, {
        organizationId: c.organization_id,
        leadId: p.lead_id,
        motivo: c.motivo,
        observacao: c.instrucoes ?? null,
        pedidaPor: { tipo: "campanha", id: c.id },
        agora,
      });
      if (pedido.ok) {
        await atualizarContato(admin, c, p.id, { situacao: "em_ligacao", tentativas: p.tentativas + 1, ultima_ligacao_id: pedido.ligacaoId }, agora);
        r.liberadas += 1;
      } else if (RECUSAS_QUE_ESPERAM.has(pedido.motivo)) {
        await atualizarContato(admin, c, p.id, { proxima_em: new Date(agora.getTime() + ESPERA_DO_LIMITE_DO_DIA_MS).toISOString() }, agora);
      } else {
        await atualizarContato(admin, c, p.id, { situacao: "recusado", resultado: "recusada", motivo_da_recusa: pedido.motivo }, agora);
        r.concluidos += 1;
      }
    }
  }

  // 3. Acabou?
  const { count } = await admin
    .from("voice_call_campaign_contacts")
    .select("id", { count: "exact", head: true })
    .eq("organization_id", c.organization_id)
    .eq("campanha_id", c.id)
    .in("situacao", ["pendente", "em_ligacao"]);
  if ((count ?? 0) === 0) {
    await admin
      .from("voice_call_campaigns")
      .update({ situacao: "concluida", concluida_em: agora.toISOString(), atualizada_em: agora.toISOString() })
      .eq("organization_id", c.organization_id)
      .eq("id", c.id)
      .eq("situacao", "rodando");
    r.campanhasConcluidas += 1;
  }
}

/** Minutos até tentar de novo depois deste resultado; `null` encerra. */
export function minutosAteRepetir(c: Pick<Campanha, "repeticao" | "intervalo_minutos">, resultado: string): number | null {
  const mapa = c.repeticao && Object.keys(c.repeticao).length > 0 ? c.repeticao : { nao_atendeu: c.intervalo_minutos, falhou: c.intervalo_minutos };
  const m = mapa[resultado];
  return typeof m === "number" && m >= 0 ? m : null;
}

/** Fora do horário da campanha? Devolve a próxima abertura; `null` quando está dentro ou sem horário próprio. */
async function foraDoHorarioDaCampanha(admin: Admin, c: Campanha, agora: Date): Promise<{ proxima: Date | null } | null> {
  const janela = janelaSchema.safeParse(c.janela);
  if (!c.janela || !janela.success) return null;
  const { data: org } = await admin.from("organizations").select("timezone").eq("id", c.organization_id).maybeSingle();
  const fuso = fusoUtilizavel((org as { timezone?: string | null } | null)?.timezone);
  if (dentroDoHorario(agora, fuso, janela.data)) return null;
  return { proxima: proximoHorarioPermitido(agora, fuso, janela.data) };
}
