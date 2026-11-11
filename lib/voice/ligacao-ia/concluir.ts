/**
 * NAUTILUS (6.6): o que o CRM faz quando uma ligação da IA termina.
 *
 * Roda no agente de voz, no fim da ligação atendida e quando o telefone tocou
 * sem ninguém atender. Em ordem:
 *
 * 1. resume a conversa (`resumo.ts`) e decide o resultado: o que a IA registrou
 *    na ligação vence; sem registro, vale o do resumo;
 * 2. age pelo resultado: confirma o horário marcado, abre a tarefa de retorno
 *    para uma pessoa da equipe, ou anota que o contato não quer mais ligação;
 * 3. grava uma linha na linha do tempo do negócio e o desfecho na ligação.
 *
 * Cada passo é independente: um que falha vira log e o seguinte roda. A
 * ligação já aconteceu, e perder o registro dela seria pior que perder um efeito.
 */
import { randomUUID } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";

import { alterarAgendamentoHandler } from "@/app/api/v1/agenda/agendamentos/_handler";
import { audit } from "@/lib/audit";
import { emitLeadActivity } from "@/lib/leads/activity-emitter";
import { logger } from "@/lib/logger";
import { loadEligibleAttendants } from "@/lib/routing/eligibles";
import { selectByLoad } from "@/lib/routing/decide";
import { criarTarefaInterna } from "@/lib/tarefas/criar-tarefa";

import {
  lerMetadadoDaLigacaoIa,
  RESULTADOS_QUE_PEDEM_RETORNO,
  ROTULO_DO_MOTIVO,
  ROTULO_DO_RESULTADO,
  type ArgumentosDoResultado,
  type MetadadoDaLigacaoIa,
  type ResultadoDaLigacao,
} from "./missao";
import type { TurnoDaLigacao } from "./resumo";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Admin = SupabaseClient<any>;

/** Etiquetas que a ligação de validação de número põe no contato. */
export const ETIQUETA_TELEFONE_VALIDADO = "telefone validado";
export const ETIQUETA_TELEFONE_ERRADO = "telefone errado";

export interface LigacaoParaConcluir {
  id: string;
  organization_id: string;
  lead_id: string | null;
  contact_id: string | null;
  ai_agent_id: string | null;
  metadata: Record<string, unknown> | null;
}

export interface EntradaDaConclusao {
  ligacao: LigacaoParaConcluir;
  atendeu: boolean;
  turnos: readonly TurnoDaLigacao[];
  /** O que a IA registrou com a ferramenta, quando registrou. */
  registroDaIa: ArgumentosDoResultado | null;
  duracaoMs: number | null;
  agora: Date;
  /** O que a conversa trouxe além do resultado (6.6, Fase 5): a nota da pesquisa NPS. */
  extras?: { notaNps?: number | null };
}

export interface DependenciasDaConclusao {
  resumir: (motivo: MetadadoDaLigacaoIa["motivo"], turnos: readonly TurnoDaLigacao[]) => Promise<{
    resumo: string;
    resultado: ArgumentosDoResultado["resultado"];
  } | null>;
}

/** O resultado final: o registro da IA, depois o resumo, depois "conversou". */
export function resultadoFinal(
  atendeu: boolean,
  registro: ArgumentosDoResultado | null,
  doResumo: { resultado: ArgumentosDoResultado["resultado"] } | null,
): ResultadoDaLigacao {
  if (!atendeu) return "nao_atendeu";
  return registro?.resultado ?? doResumo?.resultado ?? "outro";
}

/** A frase da linha do tempo. O resumo vai junto porque é o que a equipe lê na ficha. */
export function fraseDaLinhaDoTempo(
  motivo: MetadadoDaLigacaoIa["motivo"],
  resultado: ResultadoDaLigacao,
  resumo: string | null,
  observacao: string | null,
): string {
  if (resultado === "nao_atendeu") return `A IA ligou para ${ROTULO_DO_MOTIVO[motivo].toLowerCase()} e ninguém atendeu.`;
  const partes = [`Ligação da IA (${ROTULO_DO_MOTIVO[motivo].toLowerCase()}): ${ROTULO_DO_RESULTADO[resultado].toLowerCase()}.`];
  if (resumo) partes.push(resumo);
  else if (observacao) partes.push(observacao);
  return partes.join(" ");
}

/**
 * Quem liga de volta: o dono do negócio; sem dono, a pessoa disponível com
 * menos conversas abertas (o mesmo rodízio da Inbox); sem ninguém disponível,
 * quem pediu a ligação.
 */
async function quemRetorna(
  admin: Admin,
  organizationId: string,
  donoDoNegocio: string | null,
  meta: MetadadoDaLigacaoIa,
  agora: Date,
): Promise<string | null> {
  if (donoDoNegocio) return donoDoNegocio;
  try {
    const livres = await loadEligibleAttendants(admin, organizationId, agora, { kind: "organization_summary" });
    const escolhido = selectByLoad(livres);
    if (escolhido) return escolhido;
  } catch (err) {
    logger.warn("[ligacao-ia] rodízio indisponível para o retorno", {
      organization_id: organizationId,
      error: err instanceof Error ? err.message : String(err),
    });
  }
  return meta.pedida_por.tipo === "usuario" ? meta.pedida_por.id : null;
}

export async function concluirLigacaoDaIa(
  admin: Admin,
  e: EntradaDaConclusao,
  deps: DependenciasDaConclusao,
): Promise<{ resultado: ResultadoDaLigacao; tarefaId: string | null } | null> {
  const meta = lerMetadadoDaLigacaoIa(e.ligacao.metadata);
  if (!meta) return null;
  const orgId = e.ligacao.organization_id;

  const doResumo = e.atendeu ? await deps.resumir(meta.motivo, e.turnos).catch(() => null) : null;
  const resultado = resultadoFinal(e.atendeu, e.registroDaIa, doResumo);
  const observacao = e.registroDaIa?.observacao?.trim() || null;
  const resumo = doResumo?.resumo ?? null;
  let tarefaId: string | null = null;

  // ① confirmar o horário marcado
  if (resultado === "confirmou" && meta.appointment_id) {
    try {
      await alterarAgendamentoHandler(
        admin,
        {
          organization_id: orgId,
          actor: { type: "ai_agent", id: e.ligacao.id, role: "ai_operator", ...(e.ligacao.ai_agent_id ? { agent_id: e.ligacao.ai_agent_id } : {}) },
          requestId: randomUUID(),
        },
        { id: meta.appointment_id, status: "confirmed" },
      );
    } catch (err) {
      logger.warn("[ligacao-ia] não confirmou o horário", {
        voice_call_id: e.ligacao.id,
        error: err instanceof Error ? err.message : String(err),
      });
    }
  }

  // ② não quer mais ligação: só ligação, o WhatsApp segue respondendo
  if (resultado === "nao_ligar_mais" && e.ligacao.contact_id) {
    const { data: c } = await admin
      .from("contacts")
      .select("consent")
      .eq("organization_id", orgId)
      .eq("id", e.ligacao.contact_id)
      .maybeSingle();
    const consent = ((c as { consent?: Record<string, unknown> } | null)?.consent ?? {}) as Record<string, unknown>;
    const { error } = await admin
      .from("contacts")
      .update({
        consent: {
          ...consent,
          ligacao: { declined_at: e.agora.toISOString(), source: "ligacao_ia", voice_call_id: e.ligacao.id },
        },
      })
      .eq("organization_id", orgId)
      .eq("id", e.ligacao.contact_id);
    if (error) {
      logger.error("[ligacao-ia] não gravou a recusa de ligação", { voice_call_id: e.ligacao.id, error: error.message });
    } else {
      await audit({
        action: "lgpd.consent_changed",
        organizationId: orgId,
        resourceType: "contacts",
        resourceId: e.ligacao.contact_id,
        metadata: { canal: "ligacao", recusou: true, origem: "ligacao_ia", voice_call_id: e.ligacao.id },
      });
    }
  }

  // ②b validação do número (6.6, parte 2): etiqueta e data no contato, para o
  // filtro e para a campanha seguinte. Uma etiqueta tira a outra.
  if ((resultado === "numero_confirmado" || resultado === "numero_errado") && e.ligacao.contact_id) {
    const { data: c } = await admin
      .from("contacts")
      .select("tags, custom_fields")
      .eq("organization_id", orgId)
      .eq("id", e.ligacao.contact_id)
      .maybeSingle();
    const atual = (c as { tags?: string[] | null; custom_fields?: Record<string, unknown> | null } | null) ?? null;
    const nova = resultado === "numero_confirmado" ? ETIQUETA_TELEFONE_VALIDADO : ETIQUETA_TELEFONE_ERRADO;
    const tags = [...new Set([...(atual?.tags ?? []).filter((t) => t !== ETIQUETA_TELEFONE_VALIDADO && t !== ETIQUETA_TELEFONE_ERRADO), nova])];
    const { error } = await admin
      .from("contacts")
      .update({
        tags,
        custom_fields: {
          ...(atual?.custom_fields ?? {}),
          telefone_validado: { resultado, em: e.agora.toISOString(), voice_call_id: e.ligacao.id },
        },
      })
      .eq("organization_id", orgId)
      .eq("id", e.ligacao.contact_id);
    if (error) logger.error("[ligacao-ia] não marcou a validação do número", { voice_call_id: e.ligacao.id, error: error.message });
  }

  // ②c pesquisa de satisfação: a nota fica no contato, e quem deu 0 a 6 (detrator,
  // na régua do NPS) vira tarefa de retorno logo abaixo.
  const notaNps = typeof e.extras?.notaNps === "number" && e.extras.notaNps >= 0 && e.extras.notaNps <= 10 ? e.extras.notaNps : null;
  if (resultado === "nps_respondido" && notaNps !== null && e.ligacao.contact_id) {
    const { data: c } = await admin
      .from("contacts")
      .select("custom_fields")
      .eq("organization_id", orgId)
      .eq("id", e.ligacao.contact_id)
      .maybeSingle();
    const campos = ((c as { custom_fields?: Record<string, unknown> | null } | null)?.custom_fields ?? {}) as Record<string, unknown>;
    const { error } = await admin
      .from("contacts")
      .update({ custom_fields: { ...campos, nps: { nota: notaNps, motivo: observacao, em: e.agora.toISOString(), voice_call_id: e.ligacao.id } } })
      .eq("organization_id", orgId)
      .eq("id", e.ligacao.contact_id);
    if (error) logger.error("[ligacao-ia] não gravou a nota do NPS", { voice_call_id: e.ligacao.id, error: error.message });
  }
  const pedeRetorno =
    RESULTADOS_QUE_PEDEM_RETORNO.includes(resultado) ||
    resultado === "acordo_fechado" ||
    (resultado === "nps_respondido" && notaNps !== null && notaNps <= 6);

  // ③ uma pessoa liga de volta
  if (pedeRetorno && e.ligacao.lead_id) {
    const { data: n } = await admin
      .from("crm_leads")
      .select("owner_user_id")
      .eq("organization_id", orgId)
      .eq("id", e.ligacao.lead_id)
      .maybeSingle();
    const responsavel = await quemRetorna(
      admin,
      orgId,
      (n as { owner_user_id?: string | null } | null)?.owner_user_id ?? null,
      meta,
      e.agora,
    );
    if (responsavel) {
      const r = await criarTarefaInterna(admin, {
        organizationId: orgId,
        titulo:
          resultado === "remarcar"
            ? "Remarcar o horário de {{contact.name}} (pedido na ligação da IA)"
            : resultado === "acordo_fechado"
              ? "Confirmar o acordo de pagamento de {{contact.name}} (fechado na ligação da IA)"
              : resultado === "nps_respondido"
                ? "Ligar para {{contact.name}}: nota baixa na pesquisa de satisfação"
                : "Ligar de volta para {{contact.name}} (pedido na ligação da IA)",
        venceEmDias: 0,
        atribuirA: { usuario_id: responsavel },
        prioridade: "high",
        leadId: e.ligacao.lead_id,
        contactId: e.ligacao.contact_id,
        descricao: [observacao, resumo].filter(Boolean).join("\n\n") || null,
        origem: "ligacao_ia",
        agora: e.agora,
      });
      if (r.ok) tarefaId = r.tarefa_id;
      else logger.warn("[ligacao-ia] tarefa de retorno não criada", { voice_call_id: e.ligacao.id, codigo: r.codigo });
    } else {
      logger.warn("[ligacao-ia] ninguém para retornar a ligação", { voice_call_id: e.ligacao.id });
    }
  }

  // ④ linha do tempo do negócio
  if (e.ligacao.lead_id) {
    const r = await emitLeadActivity(admin, {
      organizationId: orgId,
      leadId: e.ligacao.lead_id,
      contactId: e.ligacao.contact_id,
      type: e.atendeu ? "voice_call" : "voice_call_unanswered",
      sourceModule: "voice_calls",
      sourceId: e.ligacao.id,
      actor: { type: "ai_agent", id: e.ligacao.id, role: "ai_operator", ...(e.ligacao.ai_agent_id ? { agent_id: e.ligacao.ai_agent_id } : {}) },
      reason: fraseDaLinhaDoTempo(meta.motivo, resultado, resumo, observacao),
      payload: {
        ligacao_ia: true,
        motivo: meta.motivo,
        resultado,
        duracao_s: e.duracaoMs != null ? Math.round(e.duracaoMs / 1000) : null,
        ...(tarefaId ? { tarefa_id: tarefaId } : {}),
      },
    });
    if (!r.ok) logger.warn("[ligacao-ia] linha do tempo não gravada", { voice_call_id: e.ligacao.id, error: r.error });
  }

  // ⑤ o desfecho na própria ligação, para a tela de Chamadas
  const { data: atual } = await admin.from("voice_calls").select("metadata").eq("id", e.ligacao.id).maybeSingle();
  const metadata = ((atual as { metadata?: Record<string, unknown> } | null)?.metadata ?? e.ligacao.metadata ?? {}) as Record<
    string,
    unknown
  >;
  await admin
    .from("voice_calls")
    .update({
      metadata: {
        ...metadata,
        ligacao_ia: {
          ...((metadata.ligacao_ia as Record<string, unknown>) ?? {}),
          resultado,
          resumo: resumo ?? observacao,
          concluida_em: e.agora.toISOString(),
          tarefa_id: tarefaId,
        },
      },
    })
    .eq("id", e.ligacao.id);

  return { resultado, tarefaId };
}
