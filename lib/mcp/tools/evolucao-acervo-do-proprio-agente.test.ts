/**
 * `crm_search_knowledge`: o agente consulta só o próprio acervo.
 *
 * A identidade do agente vem do contexto autenticado (`actor.agent_id`), e o
 * argumento `assistente_id` que o modelo escreve não troca o acervo. Quem não é
 * agente (cliente MCP de pessoa) continua escolhendo o assistente.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

const resolverAcervoDoAgente = vi.fn();
const buscarConhecimento = vi.fn();

vi.mock("@/lib/ai/knowledge/busca", () => ({
  LIMIAR_PADRAO_BUSCA: 0.5,
  resolverAcervoDoAgente: (...a: unknown[]) => resolverAcervoDoAgente(...a),
  buscarConhecimento: (...a: unknown[]) => buscarConhecimento(...a),
}));

import type { McpContext } from "@/lib/mcp/types";

import { crmSearchKnowledge } from "./evolucao";

const PROPRIO = "11111111-1111-4111-8111-111111111111";
const OUTRO = "22222222-2222-4222-8222-222222222222";

function ctxDe(actor: McpContext["actor"]): McpContext {
  return {
    organizationId: "org-1",
    role: "ai_operator",
    actor,
    apiTokenId: null,
    requestId: "req-1",
    supabase: {},
  } as unknown as McpContext;
}

const agente = ctxDe({
  type: "ai_agent",
  id: "run-1",
  agent_id: PROPRIO,
  role: "ai_operator",
});

beforeEach(() => {
  resolverAcervoDoAgente.mockReset().mockResolvedValue(["fonte-1"]);
  buscarConhecimento
    .mockReset()
    .mockResolvedValue({ trechos: [{ texto: "x" }], melhorSimilaridade: 0.9 });
});

describe("crm_search_knowledge: acervo do próprio agente", () => {
  it("agente que pede o acervo de outro assistente recebe recusa e nada é buscado", async () => {
    const r = (await crmSearchKnowledge.handler(
      { pergunta: "manual", quantidade: 5, assistente_id: OUTRO },
      agente,
    )) as Record<string, unknown>;

    expect(r.erro).toBe("assistente_de_outro_agente");
    expect(resolverAcervoDoAgente).not.toHaveBeenCalled();
    expect(buscarConhecimento).not.toHaveBeenCalled();
  });

  it("agente sem argumento busca no próprio acervo (agent_id do contexto, não o id do run)", async () => {
    const r = (await crmSearchKnowledge.handler({ pergunta: "preço", quantidade: 5 }, agente)) as Record<
      string,
      unknown
    >;

    expect(r.erro).toBeUndefined();
    expect(resolverAcervoDoAgente).toHaveBeenCalledWith({}, "org-1", PROPRIO);
  });

  it("agente que informa o próprio id segue normal", async () => {
    await crmSearchKnowledge.handler(
      { pergunta: "preço", quantidade: 5, assistente_id: PROPRIO },
      agente,
    );
    expect(resolverAcervoDoAgente).toHaveBeenCalledWith({}, "org-1", PROPRIO);
  });

  it("pessoa por cliente MCP continua escolhendo o assistente", async () => {
    const pessoa = ctxDe({ type: "user", id: "user-1" });
    await crmSearchKnowledge.handler(
      { pergunta: "preço", quantidade: 5, assistente_id: OUTRO },
      pessoa,
    );
    expect(resolverAcervoDoAgente).toHaveBeenCalledWith({}, "org-1", OUTRO);
  });
});
