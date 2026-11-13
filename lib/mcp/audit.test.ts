import { describe, it, expect, vi, beforeEach } from "vitest";

const auditSpy = vi.fn();
vi.mock("@/lib/audit", () => ({ audit: (e: unknown) => auditSpy(e) }));

import { auditMcpToolCall } from "./audit";
import type { McpContext } from "./types";

const ctx = {
  organizationId: "bcc12320-f555-4fef-8d90-38a0ac5950e0",
  apiTokenId: "d7ba0e68-0000-4000-8000-000000000001",
  requestId: "req-1",
  // Um token comum vira actor.type='user' com id = id do TOKEN (lib/mcp/auth.ts).
  actor: { type: "user", id: "d7ba0e68-0000-4000-8000-000000000001", role: "manager" },
} as unknown as McpContext;

describe("auditMcpToolCall", () => {
  beforeEach(() => auditSpy.mockClear());

  it("não manda o nome da tool em resource_id (coluna uuid no banco)", async () => {
    // Defeito de origem: resourceId recebia "crm_create_lead" e todo insert
    // morria com «invalid input syntax for type uuid», em silêncio — nenhuma
    // chamada MCP era auditada.
    await auditMcpToolCall({
      ctx, toolName: "crm_create_lead", args: {}, durationMs: 12, success: true,
    });
    const e = auditSpy.mock.calls[0]![0];
    expect(e.resourceId).toBeNull();
    expect(e.resourceType).toBe("mcp_tool");
    expect(e.metadata.tool_name).toBe("crm_create_lead");
  });

  it("não manda id de token em actorUserId (FK para auth.users)", async () => {
    await auditMcpToolCall({
      ctx, toolName: "crm_list_leads", args: {}, durationMs: 5, success: true,
    });
    const e = auditSpy.mock.calls[0]![0];
    expect(e.actorUserId).toBeNull();
    expect(e.actorApiTokenId).toBe(ctx.apiTokenId);
  });

  it("escreve os campos de que o painel de uso depende para ler", async () => {
    // Contrato entre as duas pontas. `fn_agent_tool_usage` (migration 0103)
    // agrega por `action='mcp.tool_called'`, lê `metadata->>'tool_name'`,
    // conta falha por `metadata->>'success' = 'false'` e amarra a chamada ao
    // agente por `request_id = ai_agent_runs.id`. Renomear qualquer um destes
    // aqui zera o painel na tela sem quebrar teste nenhum do emissor — e "0
    // usos" é indistinguível de "nunca usada".
    await auditMcpToolCall({
      ctx, toolName: "crm_move_lead_stage", args: {}, durationMs: 9,
      success: false, errorMessage: "stage_not_found",
    });
    const e = auditSpy.mock.calls[0]![0];
    expect(e.action).toBe("mcp.tool_called");
    expect(e.requestId).toBe(ctx.requestId);
    expect(e.metadata.tool_name).toBe("crm_move_lead_stage");
    expect(e.metadata.success).toBe(false);
  });

  it("redige segredos nos argumentos", async () => {
    await auditMcpToolCall({
      ctx, toolName: "crm_get_contact", args: { cpf: "12345678900", query: "joana" },
      durationMs: 3, success: true,
    });
    const e = auditSpy.mock.calls[0]![0];
    expect(e.metadata.args.cpf).toBe("[redacted]");
    // Lote 6: texto livre não entra na auditoria; fica só o tamanho.
    expect(e.metadata.args.query).toBe("[texto: 5 caracteres]");
  });

  it("guarda a forma dos argumentos, nunca nome, telefone, e-mail ou texto", async () => {
    const contato = "fb620000-0000-4000-8000-000000000016";
    await auditMcpToolCall({
      ctx,
      toolName: "crm_update_contact",
      args: {
        contact_id: contato,
        name: "Fulana de Tal",
        phone_number: "+5511987654321",
        email: "fulana@exemplo.com.br",
        limit: 20,
        is_blocked: false,
        tags: ["vip", contato],
        custom_fields: { cidade: "Campinas", nivel: { valor: "ouro", fundo: { mais: { x: "y" } } } },
        observacao: null,
      },
      durationMs: 3,
      success: false,
      errorMessage: "e-mail fulana@exemplo.com.br já existe para o telefone +5511987654321",
    });
    const e = auditSpy.mock.calls[0]![0];
    expect(e.metadata.args).toEqual({
      contact_id: contato,
      name: "[texto: 13 caracteres]",
      phone_number: "[texto: 14 caracteres]",
      email: "[texto: 21 caracteres]",
      limit: 20,
      is_blocked: false,
      tags: ["[texto: 3 caracteres]", contato],
      custom_fields: { cidade: "[texto: 8 caracteres]", nivel: { valor: "[texto: 4 caracteres]", fundo: { mais: "[objeto]" } } },
      observacao: null,
    });
    const gravado = JSON.stringify(e.metadata);
    for (const pessoal of ["Fulana", "fulana@exemplo.com.br", "+5511987654321", "987654321", "Campinas"]) {
      expect(gravado).not.toContain(pessoal);
    }
  });

  it("grava só o NÚMERO de bytes da resposta, quando informado", async () => {
    await auditMcpToolCall({
      ctx, toolName: "crm_query_external_data", args: {}, durationMs: 4, success: true, resultBytes: 1234,
    });
    const e = auditSpy.mock.calls[0]![0];
    expect(e.metadata.result_bytes).toBe(1234);
    expect(JSON.stringify(e.metadata)).not.toContain("conteudo");
  });

  it("sem tamanho informado, o campo não existe; número inválido também não entra", async () => {
    await auditMcpToolCall({ ctx, toolName: "crm_list_leads", args: {}, durationMs: 4, success: true });
    expect("result_bytes" in auditSpy.mock.calls[0]![0].metadata).toBe(false);
    await auditMcpToolCall({ ctx, toolName: "crm_list_leads", args: {}, durationMs: 4, success: true, resultBytes: -5 });
    expect("result_bytes" in auditSpy.mock.calls[1]![0].metadata).toBe(false);
    await auditMcpToolCall({ ctx, toolName: "crm_list_leads", args: {}, durationMs: 4, success: true, resultBytes: Number.NaN });
    expect("result_bytes" in auditSpy.mock.calls[2]![0].metadata).toBe(false);
  });
});
