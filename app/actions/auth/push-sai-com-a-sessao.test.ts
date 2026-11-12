/**
 * Quem encerra a sessão em todos os aparelhos leva os avisos (push) junto.
 *
 * "Sair" e "Sair de todos os dispositivos" já apagavam as inscrições de push.
 * Redefinir a senha pelo link do e-mail (o `signOut()` do fim é global) e usar
 * um código de recuperação (que encerra todas as sessões) não apagavam: o
 * aparelho desconectado, às vezes o perdido, seguia recebendo aviso da empresa.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

import { headers } from "next/headers";
import { createClient } from "@/lib/supabase/server";
import { encerrarPushDeTodosOsAparelhos } from "@/lib/notifications/encerrar-push-de-todos-os-aparelhos";

const ordem: string[] = [];

vi.mock("next/headers", () => ({ headers: vi.fn() }));
vi.mock("next/navigation", () => ({ redirect: vi.fn() }));
vi.mock("@/lib/supabase/server", () => ({ createClient: vi.fn() }));
vi.mock("@/lib/notifications/encerrar-push-de-todos-os-aparelhos", () => ({
  encerrarPushDeTodosOsAparelhos: vi.fn(async () => {
    ordem.push("push");
  }),
}));
vi.mock("@/lib/audit", async (orig) => ({
  ...(await orig<Record<string, unknown>>()),
  audit: vi.fn(async () => undefined),
  isServiceRoleConfigured: () => true,
}));
vi.mock("@/lib/auth/dispositivo-confiavel", () => ({ esquecerDispositivosConfiaveis: vi.fn(async () => undefined) }));
vi.mock("@/lib/branding/saida", async (orig) => ({
  ...(await orig<Record<string, unknown>>()),
  marcaDaSaida: vi.fn(async () => ({ nome: "Marca", logoUrl: null, accent: "#123456", frente: "#ffffff" })),
}));
vi.mock("@/lib/email/roteador", () => ({ sendEmail: vi.fn(async () => ({ ok: true, via: "smtp" })) }));
vi.mock("@/lib/auth/recovery-codes", () => ({
  hashRecoveryCode: (c: string) => `hash:${c}`,
  normalizeRecoveryCode: (c: string) => c.trim().toUpperCase(),
}));
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    auth: {
      admin: {
        listUsers: async () => ({ data: { users: [{ id: "u-dona", email: "dona@example.com", user_metadata: {} }] }, error: null }),
        mfa: { listFactors: async () => ({ data: { factors: [] }, error: null }), deleteFactor: async () => ({ error: null }) },
      },
    },
    rpc: async () => {
      ordem.push("sessoes");
      return { data: 2, error: null };
    },
    from: () => {
      const q = {
        select: () => q,
        eq: () => q,
        is: () => q,
        limit: () => q,
        update: () => ({ eq: async () => ({ error: null }) }),
        maybeSingle: async () => ({ data: { id: "rc1", used_at: null }, error: null }),
      };
      return q;
    },
  }),
}));

beforeEach(() => {
  vi.resetModules();
  ordem.length = 0;
  vi.mocked(encerrarPushDeTodosOsAparelhos).mockClear();
  vi.mocked(headers).mockResolvedValue({
    get: (k: string) => (k === "x-forwarded-for" ? "203.0.113.90" : null),
  } as never);
});

describe("o push sai junto com a sessão", () => {
  it("redefinir a senha apaga as inscrições antes do signOut global", async () => {
    vi.mocked(createClient).mockResolvedValue({
      auth: {
        getUser: async () => ({ data: { user: { id: "u-dona", email: "dona@example.com" } } }),
        mfa: { getAuthenticatorAssuranceLevel: async () => ({ data: { currentLevel: "aal1", nextLevel: "aal1" } }) },
        updateUser: async () => ({ error: null }),
        signOut: async () => {
          ordem.push("signOut");
          return { error: null };
        },
      },
    } as never);
    const { updatePassword } = await import("./updatePassword");
    await updatePassword({ password: "Senha-Nova-Forte-123", password_confirm: "Senha-Nova-Forte-123" });

    expect(vi.mocked(encerrarPushDeTodosOsAparelhos)).toHaveBeenCalledWith("u-dona", null);
    expect(ordem).toEqual(["push", "signOut"]);
  });

  it("a troca de senha que falhou não mexe no push", async () => {
    vi.mocked(createClient).mockResolvedValue({
      auth: {
        getUser: async () => ({ data: { user: { id: "u-dona", email: "dona@example.com" } } }),
        mfa: { getAuthenticatorAssuranceLevel: async () => ({ data: { currentLevel: "aal1", nextLevel: "aal1" } }) },
        updateUser: async () => ({ error: { message: "weak password" } }),
        signOut: async () => ({ error: null }),
      },
    } as never);
    const { updatePassword } = await import("./updatePassword");
    await updatePassword({ password: "Senha-Nova-Forte-123", password_confirm: "Senha-Nova-Forte-123" });

    expect(vi.mocked(encerrarPushDeTodosOsAparelhos)).not.toHaveBeenCalled();
  });

  it("o código de recuperação aceito encerra as sessões e o push", async () => {
    const { useRecoveryCode: consumir } = await import("./useRecoveryCode");
    await consumir({ email: "dona@example.com", code: "BOMCODE2" });

    expect(vi.mocked(encerrarPushDeTodosOsAparelhos)).toHaveBeenCalledWith("u-dona", null);
    expect(ordem).toEqual(["sessoes", "push"]);
  });
});
