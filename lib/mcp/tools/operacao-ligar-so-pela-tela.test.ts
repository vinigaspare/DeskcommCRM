/**
 * Automação pelo MCP: ligar só pela tela, desligar segue pelo MCP.
 *
 * Ligada, a regra roda sozinha em todo evento que casar, e as ações podem falar
 * com cliente ou mandar dados para fora. A confirmação de uma pessoa não pode
 * depender de o cliente MCP ler a descrição da ferramenta: com `is_active: true`
 * a chamada não escreve nada e devolve o link da tela da automação.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

const definirRegraAtiva = vi.fn();

vi.mock("@/lib/operacao/regras-automaticas", async (importOriginal) => {
  const real = await importOriginal<Record<string, unknown>>();
  return { ...real, definirRegraAtiva: (...a: unknown[]) => definirRegraAtiva(...a) };
});

import type { McpContext } from "@/lib/mcp/types";

import { crmSetAutomationRuleActive } from "./operacao";

const REGRA = "3f2504e0-4f89-41d3-9a0c-0305e82c3301";

const ctx = {
  organizationId: "org-1",
  role: "manager",
  actor: { type: "ai_agent", id: "run-1", role: "manager" },
  apiTokenId: "tok",
  requestId: "req-1",
  supabase: {},
} as unknown as McpContext;

beforeEach(() => {
  definirRegraAtiva.mockReset().mockResolvedValue({ id: REGRA, is_active: false });
});

describe("crm_set_automation_rule_active", () => {
  it("ligar pelo MCP é recusado com o link da tela, sem escrita", async () => {
    const r = (await crmSetAutomationRuleActive.handler({ rule_id: REGRA, is_active: true }, ctx)) as Record<
      string,
      unknown
    >;
    expect(r.erro).toBe("ligar_so_pela_tela");
    expect(r.link).toBe(`/app/webhooks/automacoes/${REGRA}`);
    expect(definirRegraAtiva).not.toHaveBeenCalled();
  });

  it("desligar segue pelo MCP", async () => {
    await crmSetAutomationRuleActive.handler({ rule_id: REGRA, is_active: false }, ctx);
    expect(definirRegraAtiva).toHaveBeenCalledTimes(1);
    expect(definirRegraAtiva.mock.calls[0]![1]).toEqual({ id: REGRA, ativa: false });
  });
});
