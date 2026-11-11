/**
 * APLICAR PROPOSTA DO FLYWHEEL VALE PARA O TEXTO QUE A TELA MOSTROU.
 *
 * A rota exige no corpo o conteúdo que a pessoa viu, entrega-o a
 * `applyProposal` (que recusa com `proposal_changed` quando o gravado é outro)
 * e guarda na auditoria o hash do texto aprovado.
 */
import { createHash } from "node:crypto";

import { beforeEach, describe, expect, it, vi } from "vitest";

const ORG = "fa430000-0000-4000-8000-0000000000b1";
const AGENTE = "fa430000-0000-4000-8000-0000000000b2";
const PROPOSTA = "fa430000-0000-4000-8000-0000000000b3";
const PESSOA = "fa430000-0000-4000-8000-0000000000b4";

vi.mock("@/lib/impersonate/support", () => ({ requireSupportWrite: vi.fn(async () => null) }));
vi.mock("@/lib/auth/require-role", () => ({
  requireRole: vi.fn(async () => ({
    ok: true,
    user: { id: PESSOA, idioma: "pt-BR" },
    org: { orgId: ORG, name: "Org", role: "admin", org_status: "active" },
  })),
}));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: vi.fn(() => ({})) }));
vi.mock("@/lib/audit", () => ({ audit: vi.fn(async () => undefined) }));
vi.mock("@/lib/ai/apply-proposal", () => ({ applyProposal: vi.fn() }));

import { applyProposal } from "@/lib/ai/apply-proposal";
import { audit } from "@/lib/audit";
import { POST } from "@/app/api/v1/ai/agents/[id]/proposals/[pid]/apply/route";

const ctx = { params: Promise.resolve({ id: AGENTE, pid: PROPOSTA }) };
const pedido = (corpo: unknown) =>
  new Request(`http://localhost/api/v1/ai/agents/${AGENTE}/proposals/${PROPOSTA}/apply`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(corpo),
  }) as never;

beforeEach(() => vi.clearAllMocks());

describe("POST .../proposals/[pid]/apply", () => {
  it("sem o texto visto no corpo: 422, e nada é aplicado", async () => {
    const res = await POST(pedido({}), ctx);
    expect(res.status).toBe(422);
    expect(applyProposal).not.toHaveBeenCalled();
  });

  it("entrega o texto visto e audita o hash dele", async () => {
    vi.mocked(applyProposal).mockResolvedValue({ ok: true, versionId: "v", versionNumber: 4 });
    const res = await POST(pedido({ content: "sempre confirme o CEP" }), ctx);
    expect(res.status).toBe(200);
    expect(applyProposal).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ conteudoVisto: "sempre confirme o CEP", orgId: ORG }),
    );
    const hash = createHash("sha256").update("sempre confirme o CEP", "utf8").digest("hex");
    expect(vi.mocked(audit).mock.calls[0]![0].metadata).toMatchObject({ content_sha256: hash });
  });

  it("texto mudou: 409 proposal_changed", async () => {
    vi.mocked(applyProposal).mockResolvedValue({ ok: false, code: "proposal_changed", message: "mudou" });
    const res = await POST(pedido({ content: "o que a pessoa leu" }), ctx);
    expect(res.status).toBe(409);
    expect((await res.json()).error.code).toBe("proposal_changed");
  });
});
