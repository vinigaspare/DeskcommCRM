/**
 * A ação `send_platform_event` (Nautilus, Bloco 5 telas): "Mandar evento para
 * as plataformas".
 *
 * Não fala com plataforma nenhuma. Emite `ad_event_rule.requested` para o
 * negócio do contexto com a regra escolhida, e quem envia é o consumidor de
 * regras (`lib/conversoes/regras.handler.ts`), pela mesma esteira de todo
 * evento: origem do contato, livro-razão, uma vez por negócio, reenvio pela
 * tela. Assim a automação não ganha um segundo caminho para a conta de mídia.
 *
 * A regra precisa ser desta empresa, ter o gatilho "Uma automação pediu" e
 * estar ligada; o consumidor confere de novo na hora de enviar.
 */
import { registerAction } from "@/lib/automation/actions";
import type { ActionCtx, ActionResultDetail } from "@/lib/automation/types";
import { EVENTO_DA_AUTOMACAO } from "@/lib/conversoes/regras-de-evento";

const TIPO = "send_platform_event";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function execute(ctx: ActionCtx, config: Record<string, unknown>): Promise<ActionResultDetail> {
  const regraId = typeof config.regra_id === "string" ? config.regra_id : "";
  if (!UUID.test(regraId)) return { type: TIPO, status: "skipped", detail: { reason: "missing_input" } };
  const lead = ctx.context.lead as { id?: unknown } | undefined;
  const leadId = typeof lead?.id === "string" ? lead.id : null;
  if (!leadId) return { type: TIPO, status: "skipped", detail: { reason: "no_lead" } };

  const { data: regra, error: erroRegra } = await ctx.admin
    .from("ad_event_rules")
    .select("id, enabled, trigger")
    .eq("organization_id", ctx.organizationId)
    .eq("id", regraId)
    .maybeSingle();
  if (erroRegra) return { type: TIPO, status: "failed", error: "leitura da regra falhou" };
  const r = regra as { enabled: boolean; trigger: string } | null;
  if (!r || r.trigger !== "automacao")
    return { type: TIPO, status: "skipped", detail: { reason: "regra_inexistente" } };
  if (!r.enabled) return { type: TIPO, status: "skipped", detail: { reason: "regra_de_evento_desligada" } };

  const { error } = await ctx.admin.rpc("emit_event", {
    p_event_type: EVENTO_DA_AUTOMACAO,
    p_entity_kind: "crm_lead",
    p_entity_id: leadId,
    p_payload: { rule_id: regraId, automation_rule_id: ctx.ruleId },
    p_metadata: { request_id: ctx.requestId, caused_by_rule: ctx.ruleId },
    p_organization_id: ctx.organizationId,
  });
  if (error) return { type: TIPO, status: "failed", error: error.message };
  return { type: TIPO, status: "success", detail: { regra_id: regraId, lead_id: leadId } };
}

registerAction({ type: TIPO, execute });
