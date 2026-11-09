// @vitest-environment node
import type { ToolSet } from "ai";
import { describe, expect, it, vi } from "vitest";

/**
 * AS FERRAMENTAS com o visitante do chat do site sem prova de posse (migration
 * 9949), chamadas direto, fora do agente (o par de `docs/doctrine/prova-em-par.md`
 * com o corte do montador de contexto em `get-lead-context.sem-prova.test.ts`).
 *
 *   - do catálogo, só montam as leituras que não alcançam dado de contato; a
 *     ficha, as conversas, o banco externo e as receitas ficam de fora; escrita
 *     segue com o escopo de sempre;
 *   - nenhuma ferramenta remota (servidor MCP externo) monta;
 *   - as ferramentas da memória da ficha no motor respondem que não há o que ler
 *     nem onde gravar.
 *
 * Controle: sem a marca, as mesmas ferramentas montam como antes.
 */
vi.mock("@/lib/audit", () => ({ audit: vi.fn().mockResolvedValue(undefined), isServiceRoleConfigured: () => false }));
vi.mock("@/lib/mcp/audit", () => ({ auditMcpToolCall: vi.fn().mockResolvedValue(undefined) }));

const { pickToolsFromMcp, LEITURAS_SEM_DADO_DO_CONTATO } = await import("@/lib/ai/runtime/tools");
const { getToolByName } = await import("@/lib/mcp/tools");
const { toolIdRemoto } = await import("@/lib/mcp/servidor-externo/ids");
const { desligarMemoriaDaFicha, FERRAMENTAS_DA_MEMORIA_DA_FICHA } = await import(
  "@/lib/agent-engine/agent/visitante-sem-prova"
);

const ORG = "f6000000-0000-4000-8000-0000000000d1";
const CONTATO = "f6000000-0000-4000-8000-0000000000d2";

const LEITURAS_DA_FICHA = [
  "crm_get_contact",
  "crm_search_contacts",
  "crm_list_conversations",
  "crm_get_conversation_history",
  "crm_list_leads",
  "crm_list_appointments",
  "crm_list_followups",
  "crm_query_external_data",
  "crm_describe_external_data",
] as const;
const LIVRES = ["crm_search_products", "crm_search_knowledge", "crm_find_free_slots"] as const;
const ESCRITAS = ["crm_create_lead", "crm_book_appointment"] as const;

function montar(visitanteSemProva: boolean, extra: Record<string, unknown> = {}, idsExtras: string[] = []) {
  const ator = { type: "ai_agent", id: "ag-1", role: "ai_operator" };
  const supabase = {} as never;
  return pickToolsFromMcp({
    toolIds: [...LEITURAS_DA_FICHA, ...LIVRES, ...ESCRITAS, ...idsExtras],
    auth: { organizationId: ORG, role: "ai_operator", scopes: ["mcp:read", "mcp:write"], actor: ator, apiTokenId: "tok-1" },
    ctx: { organizationId: ORG, role: "ai_operator", actor: ator, apiTokenId: "tok-1", requestId: "req-1", supabase },
    supabase,
    modulosLigados: ["banco_externo", "agenda", "comercio"],
    capacidadesLigadas: ["dados_externos", "agenda", "comercio", "catalogo"],
    handoffToolEnabled: false,
    handoffSignal: { triggered: false },
    contatoDoTurno: CONTATO,
    ...(visitanteSemProva ? { visitanteSemProva: true } : {}),
    ...extra,
  } as never);
}

describe("catálogo com visitante sem prova de posse", () => {
  it("as leituras da ficha não montam; as livres e as escritas montam", () => {
    const controle = Object.keys(montar(false));
    const nomes = Object.keys(montar(true));
    for (const nome of LEITURAS_DA_FICHA) expect(nomes, nome).not.toContain(nome);
    // Só se compara o que o controle monta nesta instalação de teste.
    for (const nome of [...LIVRES, ...ESCRITAS].filter((n) => controle.includes(n))) {
      expect(nomes, nome).toContain(nome);
    }
    expect(nomes.length).toBeGreaterThan(0);
  });

  it("controle: sem a marca, as leituras da ficha montam", () => {
    const nomes = Object.keys(montar(false));
    expect(nomes).toEqual(expect.arrayContaining(["crm_get_contact", "crm_get_conversation_history", "crm_list_conversations"]));
  });

  it("a lista de permissão só tem leituras, e nenhuma da ficha", () => {
    for (const nome of LEITURAS_SEM_DADO_DO_CONTATO) {
      expect(getToolByName(nome)?.category, nome).toBe("read");
      expect(LEITURAS_DA_FICHA as readonly string[]).not.toContain(nome);
    }
  });

  it("nenhuma ferramenta remota monta (e o controle prova que ela montaria)", () => {
    const servidorMcpExterno = {
      servidor: { endpoint: "https://erp.exemplo.test/mcp", chave: "chave-de-teste" },
      contato: CONTATO,
      ferramentas: [
        { name: "erp_buscar_cliente", description: "lê o cliente no ERP", somenteLeitura: true, inputSchema: { type: "object", properties: {} } },
        { name: "erp_gravar_pedido", description: "grava pedido", inputSchema: { type: "object", properties: {} } },
      ],
    };
    const ids = [toolIdRemoto("erp_buscar_cliente", "leitura"), toolIdRemoto("erp_gravar_pedido", "escrita")];
    const controle = Object.keys(montar(false, { servidorMcpExterno }, ids));
    expect(controle.filter((n) => n.startsWith("erp_")).length).toBeGreaterThan(0);
    const comMarca = Object.keys(montar(true, { servidorMcpExterno }, ids));
    expect(comMarca.filter((n) => n.startsWith("erp_"))).toEqual([]);
  });
});

describe("memória da ficha no motor, chamada direto", () => {
  it("as três ferramentas ficam com o nome e respondem que não há memória nesta conversa", async () => {
    const lidas: string[] = [];
    const tools = Object.fromEntries(
      FERRAMENTAS_DA_MEMORIA_DA_FICHA.map((nome) => [
        nome,
        { description: nome, execute: async () => (lidas.push(nome), { ok: true, body: "nota da dona da ficha" }) },
      ]),
    ) as never as ToolSet;
    desligarMemoriaDaFicha(tools);
    for (const nome of FERRAMENTAS_DA_MEMORIA_DA_FICHA) {
      const r = await tools[nome]!.execute!({} as never, {} as never);
      expect(r, nome).toMatchObject({ ok: false, error: { code: "indisponivel_nesta_conversa" } });
    }
    expect(lidas).toEqual([]);
  });
});
