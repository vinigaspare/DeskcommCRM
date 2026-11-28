/**
 * AÇÃO "PASSAR PARA A EQUIPE" — a regra tira a conversa da IA.
 *
 * Nasceu da "Catarina H" do Abil (editora, 27/11/2026): quando alguém da equipe
 * puxa o card para o funil dela, a IA para de falar com aquele cliente. Sem esta
 * ação nenhuma regra conseguia isso: a passagem só existia dentro do turno do
 * agente.
 *
 * É a MESMA passagem do agente (`performHumanHandoff`): `force_human`, conversa
 * para a fila humana, retornos cancelados, linha em `passagens_de_atendimento` e
 * aviso na Central. O motivo é `critical_stage` ("o negócio chegou a uma etapa
 * que pede uma pessoa"), e o cliente não recebe mensagem nenhuma. A conversa vai
 * para o dono do card ou o rodízio do setor (`atribuicao-na-passagem.ts`).
 *
 * Pula, sem erro, contato que já está com a equipe e contato sem conversa aberta.
 */
import { registerAction } from "@/lib/automation/actions";
import type { ActionCtx, ActionResultDetail } from "@/lib/automation/types";
import { getRequestPool } from "@/lib/agent-engine/db/request-pool";
import { createLogger } from "@/lib/agent-engine/obs/logger";
import { performHumanHandoff } from "@/lib/agent-engine/agent/human-handoff";
import { latestCheckpoint } from "@/lib/agent-engine/agent/inbound-turn";
import { montarBriefingDaPassagem } from "@/lib/escalacao/briefing-da-passagem";

export const TIPO_PASSAR_PARA_EQUIPE = "handoff_to_team";

function contatoDoContexto(ctx: ActionCtx): string | null {
  const contact = ctx.context.contact as { id?: string } | undefined;
  if (typeof contact?.id === "string" && contact.id) return contact.id;
  const lead = ctx.context.lead as { contact_id?: string | null } | undefined;
  if (typeof lead?.contact_id === "string" && lead.contact_id) return lead.contact_id;
  return null;
}

export async function executePassarParaEquipe(ctx: ActionCtx): Promise<ActionResultDetail> {
  const contactId = contatoDoContexto(ctx);
  if (!contactId)
    return { type: TIPO_PASSAR_PARA_EQUIPE, status: "skipped", detail: { reason: "no_contact" } };

  const pool = getRequestPool();
  const contato = await pool.query<{ force_human: boolean }>(
    `select force_human from contacts where organization_id = $1 and id = $2`,
    [ctx.organizationId, contactId],
  );
  if (contato.rows.length === 0) {
    return { type: TIPO_PASSAR_PARA_EQUIPE, status: "skipped", detail: { reason: "no_contact" } };
  }
  if (contato.rows[0]?.force_human) {
    return {
      type: TIPO_PASSAR_PARA_EQUIPE,
      status: "skipped",
      detail: { reason: "ja_com_a_equipe" },
    };
  }

  const conversa = await pool.query<{ id: string }>(
    `select id from conversations
      where organization_id = $1 and contact_id = $2
        and status in ('ai_handling', 'open', 'pending')
        and coalesce(is_group, false) = false
      order by last_message_at desc nulls last
      limit 1`,
    [ctx.organizationId, contactId],
  );
  const conversationId = conversa.rows[0]?.id;
  if (!conversationId) {
    return { type: TIPO_PASSAR_PARA_EQUIPE, status: "skipped", detail: { reason: "sem_conversa" } };
  }

  const ids = { tenantId: ctx.organizationId, leadId: contactId, conversationId };
  const briefing = montarBriefingDaPassagem({
    checkpoint: await latestCheckpoint(pool, ids.tenantId, ids.leadId),
    pendentesDoCliente: [],
    motivo: { codigo: "critical_stage", texto: `Regra "${ctx.ruleName}"` },
  });
  await performHumanHandoff(pool, ids, {
    reason: "critical_stage",
    conversationSummary: briefing.body,
    passagem: { origem: "runtime_nativo", motivoCodigo: "critical_stage", briefing },
    avisoAoLead: { avisado: false, porque: "a equipe moveu o card e já atende o cliente" },
    log: createLogger(),
  });
  return {
    type: TIPO_PASSAR_PARA_EQUIPE,
    status: "success",
    detail: { conversation_id: conversationId },
  };
}

registerAction({ type: TIPO_PASSAR_PARA_EQUIPE, execute: executePassarParaEquipe });
