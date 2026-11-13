/**
 * `/api/v1/metrics/atrito`: o teto da janela (GET) e a régua gravada por
 * mescla de primeiro nível (PATCH), sem regravar o resto de `settings`.
 */
import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { requireRole } from "@/lib/auth/require-role";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";

vi.mock("@/lib/auth/require-role", () => ({ requireRole: vi.fn() }));
vi.mock("@/lib/supabase/server", () => ({ createClient: vi.fn() }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: vi.fn() }));
vi.mock("@/lib/audit", () => ({ audit: vi.fn(async () => undefined) }));
vi.mock("@/lib/impersonate/support", () => ({ requireSupportWrite: vi.fn(async () => null) }));

const ORG = "fb610000-0000-4000-8000-0000000000a1";

function permitido(role = "manager"): void {
  vi.mocked(requireRole).mockResolvedValue({
    ok: true,
    user: { id: "fb610000-1111-4000-8000-0000000000a1", idioma: "pt-BR", locale: "pt-BR" },
    org: { orgId: ORG, name: "Org", role },
  } as never);
}

const chamadasRpc: Array<[string, Record<string, unknown>]> = [];
let atualizou = false;

function adminFalso(settings: Record<string, unknown>) {
  const cadeia: Record<string, unknown> = {};
  for (const m of ["select", "eq"]) cadeia[m] = () => cadeia;
  cadeia.maybeSingle = async () => ({ data: { settings }, error: null });
  cadeia.update = () => {
    atualizou = true;
    return cadeia;
  };
  return {
    from: () => cadeia,
    rpc: vi.fn(async (nome: string, args: Record<string, unknown>) => {
      chamadasRpc.push([nome, args]);
      return { data: { ...settings, ...(args.p_patch as Record<string, unknown>) }, error: null };
    }),
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  chamadasRpc.length = 0;
  atualizou = false;
});

describe("GET /api/v1/metrics/atrito", () => {
  it("janela acima de 366 dias responde 422 sem chamar a função", async () => {
    permitido("agent");
    const rpc = vi.fn();
    vi.mocked(createClient).mockResolvedValue({ rpc } as never);
    vi.mocked(createAdminClient).mockReturnValue(adminFalso({}) as never);

    const { GET } = await import("./route");
    const res = await GET(
      new NextRequest(
        "http://localhost/api/v1/metrics/atrito?from=2025-01-01T00:00:00.000Z&to=2026-02-05T00:00:00.000Z",
      ),
    );

    expect(res.status).toBe(422);
    expect(rpc).not.toHaveBeenCalled();
  });
});

describe("PATCH /api/v1/metrics/atrito", () => {
  it("grava só a chave `atrito`, preservando as outras réguas dela", async () => {
    permitido();
    const atuais = {
      security: { mfa_required: true },
      atrito: { abandono_horas: 72, outra_regua: 5 },
    };
    vi.mocked(createAdminClient).mockReturnValue(adminFalso(atuais) as never);

    const { PATCH } = await import("./route");
    const res = await PATCH(
      new NextRequest("http://localhost/api/v1/metrics/atrito", {
        method: "PATCH",
        body: JSON.stringify({ abandono_horas: 48 }),
      }),
    );

    expect(res.status).toBe(200);
    expect(atualizou).toBe(false);
    expect(chamadasRpc).toEqual([
      [
        "fn_mesclar_settings_da_organizacao",
        { p_org: ORG, p_patch: { atrito: { abandono_horas: 48, outra_regua: 5 } }, p_remover: [] },
      ],
    ]);
  });
});
