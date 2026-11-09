/**
 * `crm_save_org_memory` não escreve a memória comum da empresa: deixa uma
 * PROPOSTA na fila de Propostas do assistente. A memória comum entra no system
 * de todo atendimento, e só a aprovação de uma pessoa a torna ativa
 * (`lib/ai/apply-proposal.ts`).
 */
import { describe, expect, it } from "vitest";

import type { McpContext } from "@/lib/mcp/types";

import { crmSaveOrgMemory } from "./evolucao";

function ctxQueRegistra() {
  const inserts: Array<{ tabela: string; linha: Record<string, unknown> }> = [];
  const supabase = {
    from: (tabela: string) => ({
      insert: (linha: Record<string, unknown>) => {
        inserts.push({ tabela, linha });
        return {
          select: () => ({
            single: async () => ({ data: { id: "prop-1", proposed_at: "2026-11-09T00:00:00Z" }, error: null }),
          }),
        };
      },
    }),
  };
  const ctx = {
    organizationId: "org-1",
    role: "ai_operator",
    actor: { type: "ai_agent", id: "agente-1" },
    apiTokenId: null,
    requestId: "req-1",
    supabase,
    contatoDoTurno: "contato-1",
  } as unknown as McpContext;
  return { ctx, inserts };
}

describe("crm_save_org_memory deixa proposta, não memória ativa", () => {
  it("grava na fila de propostas com tipo de memória da org, e nada em org_memory_entries", async () => {
    const { ctx, inserts } = ctxQueRegistra();
    const r = (await crmSaveOrgMemory.handler(
      { titulo: "Horário de sábado", corpo: "Aos sábados a loja abre às 9h." },
      ctx,
    )) as Record<string, unknown>;

    expect(inserts.map((i) => i.tabela)).toEqual(["flywheel_distiller_proposals"]);
    expect(inserts[0]!.linha).toMatchObject({
      organization_id: "org-1",
      type: "org_memory_entry",
      target: "org",
      content: "Aos sábados a loja abre às 9h.",
      evidence: { origem: "crm_save_org_memory", titulo: "Horário de sábado", ator: "agente-1" },
    });
    expect(inserts.some((i) => i.tabela === "org_memory_entries")).toBe(false);
    // A resposta ao modelo diz que ainda não vale.
    expect(r.proposta).toMatchObject({ id: "prop-1", status: "pendente" });
    expect(String(r.aviso)).toMatch(/ainda não vale/);
  });
});
