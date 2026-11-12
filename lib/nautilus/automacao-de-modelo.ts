/**
 * NAUTILUS 6.7: criar uma automação a partir de um modelo pronto, fora da tela.
 *
 * Usado pelos dois MCPs. A regra passa pelo MESMO schema da rota
 * `POST /api/v1/automation-rules` e nasce PAUSADA, como a da tela: ligar é um
 * segundo passo, feito por uma pessoa na tela da automação (o MCP só desliga). O que o modelo deixa em branco (número, agente) vem dos argumentos; se
 * faltar, a recusa diz o quê, em vez de gravar uma regra que nunca roda.
 */
import type { SupabaseClient } from "@supabase/supabase-js";

import { audit } from "@/lib/audit";
import { MODELOS_DE_AUTOMACAO, modeloDeAutomacao } from "@/lib/nautilus/modelos-de-automacao";
import { createAutomationRuleSchema } from "@/lib/schemas";
import { encryptRuleActionSecrets } from "@/lib/webhooks/secrets";
import { createAdminClient } from "@/lib/supabase/admin";

export const IDS_DOS_MODELOS = MODELOS_DE_AUTOMACAO.map((m) => m.id) as [string, ...string[]];

export interface PedidoDeAutomacao {
  orgId: string;
  modeloId: string;
  nome?: string;
  /** Número que manda a mensagem, quando o modelo manda mensagem. */
  channelSessionId?: string;
  /** Agente de IA, quando o modelo chama a IA. */
  agentId?: string;
  ator: { userId: string | null; apiTokenId?: string | null };
  requestId: string;
}

export type ResultadoDaAutomacao =
  | { ok: true; id: string; nome: string; ligada: false; proximo_passo: string; link: string }
  | { ok: false; motivo: string };

function preencher(valor: unknown, campos: { channel_session_id?: string; agent_id?: string }): unknown {
  if (Array.isArray(valor)) return valor.map((v) => preencher(v, campos));
  if (!valor || typeof valor !== "object") return valor;
  const saida: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(valor)) {
    if (k === "channel_session_id" && v === "" && campos.channel_session_id) saida[k] = campos.channel_session_id;
    else if (k === "agent_id" && v === "" && campos.agent_id) saida[k] = campos.agent_id;
    else saida[k] = preencher(v, campos);
  }
  return saida;
}

function temBranco(valor: unknown): string[] {
  if (Array.isArray(valor)) return valor.flatMap(temBranco);
  if (!valor || typeof valor !== "object") return [];
  return Object.entries(valor).flatMap(([k, v]) =>
    (k === "channel_session_id" || k === "agent_id") && v === "" ? [k] : temBranco(v),
  );
}

export async function criarAutomacaoDeModelo(
  supabase: SupabaseClient,
  pedido: PedidoDeAutomacao,
): Promise<ResultadoDaAutomacao> {
  const modelo = modeloDeAutomacao(pedido.modeloId);
  if (!modelo) return { ok: false, motivo: `Modelo desconhecido. Use um destes: ${IDS_DOS_MODELOS.join(", ")}.` };

  // O número e o agente têm de ser DESTA empresa: a leitura vai com o cliente
  // de quem pediu, e a RLS (ou o filtro da empresa) recusa o de outra.
  if (pedido.channelSessionId) {
    const { data } = await supabase
      .from("channel_sessions")
      .select("id")
      .eq("organization_id", pedido.orgId)
      .eq("id", pedido.channelSessionId)
      .maybeSingle();
    if (!data) return { ok: false, motivo: "O número escolhido não é desta empresa." };
  }
  if (pedido.agentId) {
    const { data } = await supabase
      .from("ai_agents")
      .select("id")
      .eq("organization_id", pedido.orgId)
      .eq("id", pedido.agentId)
      .maybeSingle();
    if (!data) return { ok: false, motivo: "O agente escolhido não é desta empresa." };
  }

  const actions = preencher(modelo.regra.actions, {
    channel_session_id: pedido.channelSessionId,
    agent_id: pedido.agentId,
  });
  const faltando = [...new Set(temBranco(actions))];
  if (faltando.length > 0) {
    const nomes = faltando.map((f) => (f === "channel_session_id" ? "do número (numero_id)" : "do agente (agente_id)"));
    return { ok: false, motivo: `Este modelo precisa ${nomes.join(" e ")}. ${modelo.falta ?? ""}`.trim() };
  }

  const nome = pedido.nome?.trim() || modelo.nome;
  const parsed = createAutomationRuleSchema.safeParse({
    name: nome,
    trigger_event: modelo.regra.trigger_event,
    trigger_config: modelo.regra.trigger_config,
    conditions: modelo.regra.conditions,
    actions,
  });
  if (!parsed.success) return { ok: false, motivo: "O modelo não passou na validação das automações." };

  const seguras = await encryptRuleActionSecrets(createAdminClient(), parsed.data.actions);
  if (seguras === null) return { ok: false, motivo: "A chave de cifra desta instalação não está ativa." };

  const { data: criada, error } = await supabase
    .from("automation_rules")
    .insert({
      organization_id: pedido.orgId,
      created_by_user_id: pedido.ator.userId,
      name: parsed.data.name,
      trigger_event: parsed.data.trigger_event,
      conditions: parsed.data.conditions,
      actions: seguras,
      trigger_config: parsed.data.trigger_config ?? {},
    })
    .select("id")
    .single();
  if (error || !criada) return { ok: false, motivo: error?.message ?? "Não consegui criar a automação." };

  void audit({
    action: "automation.rule_created",
    actorUserId: pedido.ator.userId,
    actorApiTokenId: pedido.ator.apiTokenId ?? null,
    organizationId: pedido.orgId,
    resourceType: "automation_rule",
    resourceId: (criada as { id: string }).id,
    requestId: pedido.requestId,
    metadata: { name: nome, trigger_event: modelo.regra.trigger_event, modelo: modelo.id, origem: "mcp" },
  });

  return {
    ok: true,
    id: (criada as { id: string }).id,
    nome,
    ligada: false,
    proximo_passo:
      "A automação nasceu pausada. Para ligar, abra a tela da automação, confira as ações e ligue por lá: " +
      "pelo MCP ela só pode ser desligada.",
    link: `/app/webhooks/automacoes/${(criada as { id: string }).id}`,
  };
}
