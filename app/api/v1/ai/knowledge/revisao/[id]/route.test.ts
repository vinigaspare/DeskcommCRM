import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

import { audit } from "@/lib/audit";
import { requireRole } from "@/lib/auth/require-role";
import { requireSupportWrite } from "@/lib/impersonate/support";
import { createAdminClient } from "@/lib/supabase/admin";

import { POST } from "./route";

vi.mock("@/lib/impersonate/support", () => ({ requireSupportWrite: vi.fn() }));
vi.mock("@/lib/auth/require-role", () => ({ requireRole: vi.fn() }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: vi.fn() }));
vi.mock("@/lib/audit", () => ({ audit: vi.fn() }));

/**
 * A DECISÃO DA REVISÃO DO ACERVO (migration 9974).
 *
 * A rota exige gerente, passa o org da SESSÃO (nunca do corpo) para
 * `fn_acervo_decidir_trecho`, audita a decisão e responde 404 quando a função
 * não achou trecho pendente daquela organização.
 *
 * ─── SABOTAGEM (linha para reverter: `route.ts`) ────────────────────────────
 * - Trocar `requireRole("manager", …)` por "agent": cai "exige gerente".
 * - Tirar o `audit(...)`: cai "aprovar audita".
 * - Ler o org do corpo: cai "org da sessão".
 */

const ORG = "fb730000-0000-4000-8000-000000000001";
const TRECHO = "fb730000-5555-4000-8000-000000000001";
const CONVERSA = "fb730000-4444-4000-8000-000000000001";

let chamadas: Array<{ funcao: string; args: Record<string, unknown> }> = [];

const enviar = (corpo: unknown, id = TRECHO) =>
  POST(
    new NextRequest(`http://localhost/api/v1/ai/knowledge/revisao/${id}`, {
      method: "POST",
      body: JSON.stringify(corpo),
      headers: { "content-type": "application/json" },
    }),
    { params: Promise.resolve({ id }) },
  );

function adminQueDevolve(data: unknown, error: { message: string } | null = null) {
  vi.mocked(createAdminClient).mockReturnValue({
    rpc: async (funcao: string, args: Record<string, unknown>) => {
      chamadas.push({ funcao, args });
      return { data, error };
    },
  } as unknown as ReturnType<typeof createAdminClient>);
}

beforeEach(() => {
  vi.clearAllMocks();
  chamadas = [];
  vi.mocked(requireSupportWrite).mockResolvedValue(null);
  vi.mocked(requireRole).mockResolvedValue({
    ok: true,
    user: { id: "u1", idioma: "pt-BR" },
    org: { orgId: ORG, role: "manager" },
  } as Awaited<ReturnType<typeof requireRole>>);
  adminQueDevolve({
    decisao: "aprovar",
    conversation_id: CONVERSA,
    knowledge_source_id: "fonte-1",
  });
  vi.mocked(audit).mockResolvedValue(undefined);
});

describe("revisão do acervo: aprovar e descartar", () => {
  it("exige gerente", async () => {
    await enviar({ decisao: "aprovar" });
    expect(vi.mocked(requireRole).mock.calls[0]?.[0]).toBe("manager");
  });

  it("aprovar chama a função com o org da sessão e audita", async () => {
    const r = await enviar({
      decisao: "aprovar",
      organization_id: "fb730000-0000-4000-8000-0000000000ff",
    });
    expect(r.status).toBe(200);
    expect(chamadas).toEqual([
      {
        funcao: "fn_acervo_decidir_trecho",
        args: { p_org: ORG, p_chunk: TRECHO, p_decisao: "aprovar" },
      },
    ]);
    const entrada = vi.mocked(audit).mock.calls[0]?.[0];
    expect(entrada).toMatchObject({
      action: "rag.trecho_aprovado",
      organizationId: ORG,
      actorUserId: "u1",
      resourceId: TRECHO,
      metadata: { conversation_id: CONVERSA, decisao: "aprovar" },
    });
  });

  it("descartar audita com a ação própria", async () => {
    adminQueDevolve({
      decisao: "descartar",
      conversation_id: CONVERSA,
      knowledge_source_id: "fonte-1",
    });
    const r = await enviar({ decisao: "descartar" });
    expect(r.status).toBe(200);
    expect(vi.mocked(audit).mock.calls[0]?.[0]?.action).toBe("rag.trecho_descartado");
  });

  it("trecho não pendente, de outra empresa ou inexistente: 404 e nada auditado", async () => {
    adminQueDevolve(null);
    const r = await enviar({ decisao: "aprovar" });
    expect(r.status).toBe(404);
    expect(audit).not.toHaveBeenCalled();
  });

  it("decisão fora do vocabulário não chega ao banco", async () => {
    const r = await enviar({ decisao: "publicar" });
    expect(r.status).toBeGreaterThanOrEqual(400);
    expect(r.status).toBeLessThan(500);
    expect(chamadas).toEqual([]);
  });

  it("id que não é uuid: 404 sem consultar", async () => {
    const r = await enviar({ decisao: "aprovar" }, "nao-e-uuid");
    expect(r.status).toBe(404);
    expect(chamadas).toEqual([]);
  });

  it("falha do banco vira 500, sem auditoria", async () => {
    adminQueDevolve(null, { message: "boom" });
    const r = await enviar({ decisao: "aprovar" });
    expect(r.status).toBe(500);
    expect(audit).not.toHaveBeenCalled();
  });

  it("sessão sem papel: a resposta do requireRole volta como está", async () => {
    vi.mocked(requireRole).mockResolvedValue({
      ok: false,
      response: new Response(null, { status: 403 }),
    } as Awaited<ReturnType<typeof requireRole>>);
    const r = await enviar({ decisao: "aprovar" });
    expect(r.status).toBe(403);
    expect(chamadas).toEqual([]);
  });
});
