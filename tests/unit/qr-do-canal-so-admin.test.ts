/**
 * O QR DO CANAL É SÓ DE ADMINISTRADOR, COMO AS ROTAS IRMÃS.
 *
 * Ver o QR é poder parear um aparelho no número da empresa. Código de
 * pareamento, reconectar e criar canal já exigiam `requireRole("admin")`; as
 * duas rotas de QR (a do canal e a do onboarding) aceitavam qualquer membro.
 * Agora as duas passam pela mesma régua, e quem não é admin não chega ao
 * banco nem ao transporte.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

import { fail } from "@/lib/api/wrappers";

vi.mock("@/lib/auth/require-role", () => ({ requireRole: vi.fn() }));
vi.mock("@/lib/auth/server", () => ({ loadAuthUser: vi.fn(async () => null) }));
vi.mock("@/lib/supabase/server", () => ({ createClient: vi.fn() }));

import { requireRole } from "@/lib/auth/require-role";
import { createClient } from "@/lib/supabase/server";

const CANAL = "fa430000-0000-4000-8000-0000000000c1";

const ROTAS = [
  {
    nome: "canal",
    chamar: async () => {
      const { GET } = await import("@/app/api/v1/channel-sessions/[id]/qr/route");
      return GET(new Request(`http://localhost/api/v1/channel-sessions/${CANAL}/qr`), {
        params: Promise.resolve({ id: CANAL }),
      });
    },
  },
  {
    nome: "onboarding",
    chamar: async () => {
      const { GET } = await import("@/app/api/v1/onboarding/whatsapp/qr/route");
      return GET();
    },
  },
];

beforeEach(() => {
  vi.clearAllMocks();
  process.env.WAHA_API_BASE_URL = "http://waha.local";
  process.env.WAHA_API_KEY = "chave-de-teste";
});

describe.each(ROTAS)("GET do QR ($nome)", ({ chamar }) => {
  it("pede papel de admin, como pareamento, reconectar e criar canal", async () => {
    vi.mocked(requireRole).mockResolvedValue({
      ok: false,
      response: fail("forbidden_role", "Permissão insuficiente. Requer role >= admin.", 403),
    });
    const transporte = vi.spyOn(globalThis, "fetch");

    const res = await chamar();

    expect(res.status).toBe(403);
    expect(requireRole).toHaveBeenCalledWith("admin", expect.objectContaining({ resource: "channel_sessions" }));
    expect(createClient).not.toHaveBeenCalled();
    expect(transporte).not.toHaveBeenCalled();
    transporte.mockRestore();
  });
});
