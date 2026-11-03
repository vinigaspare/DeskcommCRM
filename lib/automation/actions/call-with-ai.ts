/**
 * Ação `call_with_ai` — a IA liga para o contato (Nautilus 6.6).
 *
 * Não disca: pede a ligação pelo mesmo caminho da ficha
 * (`lib/voice/ligacao-ia/pedir.ts`), que confere a regra (lead da empresa, sem
 * recusa, dentro do limite do dia) e põe na fila. Quem disca é o agente de voz,
 * no horário da empresa.
 *
 * Com gatilho de agendamento e motivo "confirmar o horário", `horas_antes` diz
 * quanto antes do horário marcado a IA liga. Sem ele, liga assim que o horário
 * de ligação da empresa permitir.
 *
 * O negócio vem do contexto; no gatilho de agendamento, que não carrega
 * negócio, é o negócio aberto do contato (`resolveActiveLeadForContact`, a
 * mesma régua do resto do sistema). Contato com dois negócios abertos em
 * funis diferentes não é adivinhado: a ação pula com o motivo.
 */
import { registerAction } from "@/lib/automation/actions";
import type { ActionCtx, ActionResultDetail } from "@/lib/automation/types";
import { resolveActiveLeadForContact, type LeadCandidate } from "@/lib/leads/active-lead";
import { MOTIVOS_DA_LIGACAO, type MotivoDaLigacao } from "@/lib/voice/ligacao-ia/missao";
import { pedirLigacaoDaIa } from "@/lib/voice/ligacao-ia/pedir";

const TIPO = "call_with_ai";

async function negocioDoContexto(ctx: ActionCtx): Promise<string | null> {
  const lead = ctx.context.lead as { id?: unknown } | undefined;
  if (typeof lead?.id === "string") return lead.id;
  const contato = ctx.context.contact as { id?: unknown } | undefined;
  if (typeof contato?.id !== "string") return null;
  const { data } = await ctx.admin
    .from("crm_leads")
    .select("id, organization_id, pipeline_id, status, last_activity_at, created_at")
    .eq("organization_id", ctx.organizationId)
    .eq("contact_id", contato.id)
    .eq("status", "open");
  const r = resolveActiveLeadForContact((data ?? []) as LeadCandidate[]);
  return r.routed ? r.leadId : null;
}

async function execute(ctx: ActionCtx, config: Record<string, unknown>): Promise<ActionResultDetail> {
  const motivo = config.motivo as MotivoDaLigacao;
  if (!MOTIVOS_DA_LIGACAO.includes(motivo)) return { type: TIPO, status: "skipped", detail: { reason: "missing_input" } };

  const leadId = await negocioDoContexto(ctx);
  if (!leadId) return { type: TIPO, status: "skipped", detail: { reason: "sem_negocio_aberto" } };

  const agora = new Date();
  const compromisso = ctx.context.appointment as { id?: unknown; starts_at?: unknown } | undefined;
  const appointmentId = typeof compromisso?.id === "string" ? compromisso.id : null;
  let naoAntesDe: Date | null = null;
  const horasAntes = typeof config.horas_antes === "number" ? config.horas_antes : null;
  if (motivo === "confirmar_agenda" && horasAntes !== null && typeof compromisso?.starts_at === "string") {
    naoAntesDe = new Date(new Date(compromisso.starts_at).getTime() - horasAntes * 3_600_000);
  }

  const r = await pedirLigacaoDaIa(ctx.admin, {
    organizationId: ctx.organizationId,
    leadId,
    motivo,
    appointmentId: motivo === "confirmar_agenda" ? appointmentId : null,
    observacao: typeof config.observacao === "string" ? config.observacao : null,
    naoAntesDe,
    pedidaPor: { tipo: "automacao", id: ctx.ruleId },
    agora,
  });
  if (!r.ok) {
    if (r.motivo === "falha") return { type: TIPO, status: "failed", error: r.mensagem };
    if (r.motivo === "sem_horario") return { type: TIPO, status: "skipped", detail: { reason: "sem_horario" } };
    // Os demais são os motivos da regra (`pode-ligar.ts`), declarados na cerca de frases.
    return { type: TIPO, status: "skipped", detail: { reason: r.motivo } };
  }
  return {
    type: TIPO,
    status: "success",
    detail: { voice_call_id: r.ligacaoId, agendada_para: r.agendadaPara, ja_estava_na_fila: r.jaEstavaNaFila },
  };
}

registerAction({ type: TIPO, execute });
