/**
 * Concluir a redefinição de senha destranca o login da conta.
 *
 * Quem chega aqui provou a posse da conta pelo link do e-mail. As falhas de
 * senha que outra origem acumulou contra ela não podem devolvê-la a um /login
 * trancado. O limitador é o de verdade (memória); o GoTrue é dublê.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

import { headers } from "next/headers";
import { createClient } from "@/lib/supabase/server";

vi.mock("next/headers", () => ({ headers: vi.fn() }));
vi.mock("next/navigation", () => ({ redirect: vi.fn() }));
vi.mock("@/lib/supabase/server", () => ({ createClient: vi.fn() }));
vi.mock("@/lib/audit", async (orig) => ({
  ...(await orig<Record<string, unknown>>()),
  audit: vi.fn(async () => undefined),
}));

function comIp(ip: string) {
  vi.mocked(headers).mockResolvedValue({
    get: (k: string) => (k === "x-forwarded-for" ? ip : null),
  } as never);
}

describe("updatePassword", () => {
  beforeEach(() => {
    vi.resetModules();
    vi.mocked(createClient).mockResolvedValue({
      auth: {
        getUser: async () => ({ data: { user: { id: "u-dona", email: "dona@example.com" } } }),
        mfa: { getAuthenticatorAssuranceLevel: async () => ({ data: { currentLevel: "aal1", nextLevel: "aal1" } }) },
        updateUser: async () => ({ error: null }),
        signOut: async () => ({ error: null }),
      },
    } as never);
  });

  it("depois da troca, a conta trancada pelo teto somado volta a aceitar login", async () => {
    const rl = await import("@/lib/auth/rate-limit");
    for (let ip = 0; ip < 6; ip++) {
      comIp(`198.51.100.${ip + 70}`);
      for (let i = 0; i < 5; i++) await rl.registrarFalhaDeLogin("dona@example.com", rl.AUTH_LIMITS.login);
    }
    comIp("203.0.113.80");
    expect(await rl.contaBloqueadaPorFalhas("dona@example.com", rl.AUTH_LIMITS.login)).toBe(true);

    const { updatePassword } = await import("./updatePassword");
    await updatePassword({ password: "Senha-Nova-Forte-123", password_confirm: "Senha-Nova-Forte-123" });

    expect(await rl.contaBloqueadaPorFalhas("dona@example.com", rl.AUTH_LIMITS.login)).toBe(false);
  });
});
