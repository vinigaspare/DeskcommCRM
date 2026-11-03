/**
 * NAUTILUS 6.7: QUAL TOKEN ALCANÇA QUAL FERRAMENTA.
 *
 * - `integracao`: `allTools`, como sempre.
 * - `uso`: um recorte das ferramentas de sempre (ler e mexer no funil, nos
 *   contatos, na agenda e nas automações) mais as próprias do MCP de uso. Todas
 *   rodam com a sessão da pessoa, então a RLS vale como na tela.
 * - `implantacao`: as de montar a empresa, mais as de ler e editar etapas.
 *
 * Um token nunca alcança a lista do outro: o de uso não cria funil nem agente,
 * e o de implantação não liga automação nem move negócio. Nada daqui entra em
 * `allTools`, então o agente de IA da empresa também não as recebe.
 */
import type { TipoDeToken } from "@/lib/mcp/tipos-de-token";

import { allTools } from "../tools";
import type { McpToolDefinition } from "../types";
import { ferramentasDeImplantacao } from "./implantacao";
import { ferramentasProprias } from "./uso";

export const DE_SEMPRE_NO_USO = [
  "crm_search_contacts",
  "crm_get_contact",
  "crm_list_leads",
  "crm_get_lead",
  "crm_list_pipelines",
  "crm_list_stages",
  "crm_move_lead_stage",
  "crm_list_appointments",
  "crm_list_automation_rules",
  "crm_set_automation_rule_active",
] as const;

export const DE_SEMPRE_NA_IMPLANTACAO = [
  "crm_list_pipelines",
  "crm_list_stages",
  "crm_create_stage",
  "crm_update_stage",
  "crm_list_automation_rules",
] as const;

function deSempre(nomes: readonly string[]): McpToolDefinition[] {
  return nomes.map((n) => {
    const tool = allTools.find((t) => t.name === n);
    if (!tool) throw new Error(`Ferramenta de sempre sumiu do catálogo: ${n}`);
    return tool;
  });
}

export function ferramentasDoToken(tipo: TipoDeToken): readonly McpToolDefinition[] {
  if (tipo === "uso") return [...deSempre(DE_SEMPRE_NO_USO), ...ferramentasProprias];
  if (tipo === "implantacao") return [...deSempre(DE_SEMPRE_NA_IMPLANTACAO), ...ferramentasDeImplantacao];
  return allTools;
}
