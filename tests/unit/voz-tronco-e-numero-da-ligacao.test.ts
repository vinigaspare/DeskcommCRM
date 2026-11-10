/**
 * POST /api/v1/calls: por onde a ligação manual sai.
 *
 * - o tronco próprio é sempre o derivado da organização (`PJSIP/org-<uuid>-trunk-endpoint`),
 *   nunca o `endpoint_name` gravado na linha;
 * - empresa que DESLIGOU o tronco próprio não liga pelo tronco global do servidor:
 *   a rota recusa com mensagem clara, sem gravar a ligação nem chamar o ARI;
 * - empresa que nunca cadastrou tronco segue no global (`VOIP_TRUNK_ENDPOINT`);
 * - o número de destino só tem dígitos, com `+` opcional.
 *
 * O ARI é dublado: nada liga.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { requireRole } from "@/lib/auth/require-role";
import { createClient } from "@/lib/supabase/server";
import { originateCall } from "@/lib/voip/ariClient";

vi.mock("@/lib/impersonate/support", () => ({ requireSupportWrite: vi.fn(async () => null) }));
vi.mock("@/lib/auth/require-role", () => ({ requireRole: vi.fn() }));
vi.mock("@/lib/supabase/server", () => ({ createClient: vi.fn() }));
vi.mock("@/lib/audit", () => ({ audit: vi.fn(async () => undefined) }));
vi.mock("@/lib/voip/ariClient", () => ({ originateCall: vi.fn(async () => ({ id: "canal-dublado" })) }));

const ORG = "fe000000-0000-4000-8000-000000000001";
const OUTRA = "fe000000-0000-4000-8000-000000000002";
const GLOBAL = "PJSIP/trunk-endpoint";

/** Supabase da sessão em memória: a linha do tronco e o insert em `voice_calls`. */
function sessao(tronco: { endpoint_name: string; is_active: boolean } | null) {
  const inseridas: Array<Record<string, unknown>> = [];
  const de = (tabela: string) => {
    const b: Record<string, unknown> = {};
    for (const m of ["select", "eq", "update"]) b[m] = () => b;
    b.maybeSingle = async () => ({ data: tabela === "voip_trunk_settings" ? tronco : null, error: null });
    b.insert = (linha: Record<string, unknown>) => {
      inseridas.push(linha);
      return b;
    };
    b.single = async () => ({ data: { id: "chamada-1" }, error: null });
    b.then = (ok: (v: unknown) => unknown) => Promise.resolve({ data: null, error: null }).then(ok);
    return b;
  };
  return { cliente: { from: de }, inseridas };
}

function pedido(corpo: Record<string, unknown>) {
  return new Request("http://x/api/v1/calls", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(corpo),
  });
}

async function ligar(tronco: { endpoint_name: string; is_active: boolean } | null, toNumber = "+5511999998888") {
  const s = sessao(tronco);
  vi.mocked(createClient).mockResolvedValue(s.cliente as never);
  const { POST } = await import("@/app/api/v1/calls/route");
  const res = await POST(pedido({ toNumber }) as never);
  return { res, corpo: (await res.json()) as { error?: { code: string; message: string } }, inseridas: s.inseridas };
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(requireRole).mockResolvedValue({
    ok: true,
    user: { id: "gerente-1" },
    org: { orgId: ORG, role: "manager" },
  } as never);
  vi.stubEnv("VOIP_TRUNK_ENDPOINT", GLOBAL);
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("o tronco da ligação manual", () => {
  it("disca pelo endpoint derivado da organização, não pelo nome gravado na linha", async () => {
    const { res } = await ligar({ endpoint_name: `org-${OUTRA}-trunk-endpoint`, is_active: true });
    expect(res.status).toBe(201);
    expect(vi.mocked(originateCall)).toHaveBeenCalledTimes(1);
    expect(vi.mocked(originateCall).mock.calls[0]![0].trunkEndpoint).toBe(`PJSIP/org-${ORG}-trunk-endpoint`);
  });

  it("tronco próprio desligado recusa, sem gravar a ligação nem cair no tronco global", async () => {
    const { res, corpo, inseridas } = await ligar({ endpoint_name: `org-${ORG}-trunk-endpoint`, is_active: false });
    expect(res.status).toBe(422);
    expect(corpo.error?.code).toBe("trunk_disabled");
    expect(corpo.error?.message).toContain("Configurações > Trunk SIP");
    expect(inseridas).toHaveLength(0);
    expect(vi.mocked(originateCall)).not.toHaveBeenCalled();
  });

  it("CONTROLE: empresa que nunca cadastrou tronco segue no global", async () => {
    const { res } = await ligar(null);
    expect(res.status).toBe(201);
    expect(vi.mocked(originateCall).mock.calls[0]![0].trunkEndpoint).toBe(GLOBAL);
  });
});

describe("o número de destino", () => {
  it("com @ ou / é recusado antes de gravar e de discar", async () => {
    for (const toNumber of ["5511999998888@org-outra-trunk-endpoint", "5511999998888/sip:x@y.invalid"]) {
      const { res, inseridas } = await ligar(null, toNumber);
      expect(res.status, toNumber).toBe(422);
      expect(inseridas).toHaveLength(0);
    }
    expect(vi.mocked(originateCall)).not.toHaveBeenCalled();
  });

  it("CONTROLE: número com espaço e hífen é gravado e discado só com dígitos", async () => {
    const { res, inseridas } = await ligar(null, "+55 11 99999-8888");
    expect(res.status).toBe(201);
    expect(inseridas[0]?.peer_phone).toBe("+5511999998888");
    expect(vi.mocked(originateCall).mock.calls[0]![0].toNumber).toBe("+5511999998888");
  });
});
