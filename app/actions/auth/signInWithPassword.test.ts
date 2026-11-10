/**
 * Issue #64 — o teto está LIGADO no login, não só disponível numa lib.
 *
 * O helper tem teste próprio (lib/auth/rate-limit.test.ts); este aqui prova a
 * fiação: a action recusa a 6ª tentativa contra a MESMA conta dentro da janela,
 * antes de falar com o GoTrue. Sem a chamada em signInWithPassword.ts, as seis
 * tentativas chegariam ao provedor e o teste fica vermelho.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

import { headers } from "next/headers";
import { createClient } from "@/lib/supabase/server";
import { redirect } from "next/navigation";
import { reconhecerDispositivoConfiavel } from "@/lib/auth/dispositivo-confiavel";

vi.mock("next/headers", () => ({ headers: vi.fn() }));
vi.mock("@/lib/supabase/server", () => ({ createClient: vi.fn() }));
vi.mock("@/lib/audit", async (orig) => ({
  ...(await orig<Record<string, unknown>>()),
  audit: vi.fn(async () => undefined),
}));
vi.mock("next/navigation", () => ({ redirect: vi.fn() }));
vi.mock("@/lib/auth/dispositivo-confiavel", () => ({ reconhecerDispositivoConfiavel: vi.fn(async () => false) }));

const signIn = vi.fn(async () => ({
  data: { user: null, session: null },
  error: { message: "Invalid login credentials", status: 400 },
}));

describe("signInWithPassword — teto de tentativas", () => {
  beforeEach(() => {
    vi.resetModules();
    signIn.mockClear();
    vi.mocked(headers).mockResolvedValue({
      get: (k: string) => (k === "x-forwarded-for" ? "203.0.113.77" : null),
    } as never);
    signIn.mockResolvedValue({
      data: { user: null, session: null },
      error: { message: "Invalid login credentials", status: 400 },
    } as never);
    vi.mocked(createClient).mockResolvedValue({
      auth: {
        signInWithPassword: signIn,
        mfa: { listFactors: vi.fn(async () => ({ data: { totp: [{ id: "f1" }] } })) },
      },
    } as never);
  });

  it("recusa a 6ª tentativa contra a mesma conta sem chamar o provedor", async () => {
    const { signInWithPassword } = await import("./signInWithPassword");
    const input = { email: "alvo@example.com", password: "senha-errada-123" };

    const resultados = [];
    for (let i = 0; i < 6; i++) {
      resultados.push(await signInWithPassword(input));
    }

    // AUTH_LIMITS.login.id = 5 → as 5 primeiras passam do teto e falham no
    // provedor; a 6ª nem chega lá.
    expect(resultados.slice(0, 5).map((r) => r.error)).toEqual(
      Array(5).fill("invalid_credentials"),
    );
    expect(resultados[5]?.error).toBe("rate_limited");
    expect(signIn).toHaveBeenCalledTimes(5);
  });

  it("acertar a senha não gasta o orçamento de bloqueio da conta", async () => {
    const { signInWithPassword } = await import("./signInWithPassword");
    const input = { email: "certo@example.com", password: "senha-certa-123" };

    // Provedor aceita, e a conta tem MFA — o retorno é mfa_required, o que
    // basta: o ponto é que o caminho de SUCESSO não incrementa o contador.
    signIn.mockResolvedValue({
      data: { user: { id: "u1" }, session: {} },
      error: null,
    } as never);

    const resultados = [];
    for (let i = 0; i < 10; i++) {
      resultados.push(await signInWithPassword(input));
    }

    // Nenhuma das dez foi barrada: se o sucesso contasse, a 6ª seria.
    expect(resultados.filter((r) => r?.error === "rate_limited")).toHaveLength(0);
    expect(signIn).toHaveBeenCalledTimes(10);
  });
});

describe("signInWithPassword — quem só sabe o e-mail não tranca a conta", () => {
  const signInCerto = vi.fn();
  function comIp(ip: string) {
    vi.mocked(headers).mockResolvedValue({
      get: (k: string) => (k === "x-forwarded-for" ? ip : null),
    } as never);
  }

  beforeEach(() => {
    vi.resetModules();
    signInCerto.mockReset();
    // O provedor só aceita a senha certa; qualquer outra é recusada.
    signInCerto.mockImplementation(async ({ password }: { password: string }) =>
      password === "senha-certa-123"
        ? { data: { user: { id: "u-dona" }, session: {} }, error: null }
        : { data: { user: null, session: null }, error: { message: "Invalid login credentials", status: 400 } },
    );
    vi.mocked(createClient).mockResolvedValue({
      auth: {
        signInWithPassword: signInCerto,
        mfa: { listFactors: vi.fn(async () => ({ data: { totp: [{ id: "f1", status: "verified" }] } })) },
      },
    } as never);
  });

  it("as falhas de um IP não barram a dona com a senha certa em outro IP", async () => {
    const { signInWithPassword } = await import("./signInWithPassword");
    comIp("203.0.113.90");
    for (let i = 0; i < 6; i++) {
      await signInWithPassword({ email: "dona@example.com", password: "senha-errada-123" });
    }
    comIp("198.51.100.200");
    const r = await signInWithPassword({ email: "dona@example.com", password: "senha-certa-123" });
    expect(r?.error).not.toBe("rate_limited");
    expect(signInCerto).toHaveBeenLastCalledWith({ email: "dona@example.com", password: "senha-certa-123" });
  });

  it("o teto da conta inteira continua barrando a adivinhação espalhada por muitos IPs", async () => {
    const { signInWithPassword } = await import("./signInWithPassword");
    // 5 erros por IP (o teto do par) em 6 IPs = 30, o teto da conta.
    for (let ip = 0; ip < 6; ip++) {
      comIp(`198.51.100.${ip + 10}`);
      for (let i = 0; i < 5; i++) {
        await signInWithPassword({ email: "dona@example.com", password: "senha-errada-123" });
      }
    }
    comIp("198.51.100.99");
    const chamadas = signInCerto.mock.calls.length;
    const r = await signInWithPassword({ email: "dona@example.com", password: "senha-errada-123" });
    expect(r?.error).toBe("rate_limited");
    expect(signInCerto.mock.calls.length).toBe(chamadas);
  });
});

describe("signInWithPassword — dispositivo confiável", () => {
  beforeEach(() => {
    vi.resetModules();
    vi.mocked(headers).mockResolvedValue({ get: () => null } as never);
    vi.mocked(createClient).mockResolvedValue({
      auth: {
        signInWithPassword: vi.fn(async () => ({
          data: { user: { id: "u1" }, session: { access_token: "jwt-novo" } },
          error: null,
        })),
        mfa: { listFactors: vi.fn(async () => ({ data: { totp: [{ id: "f1", status: "verified" }] } })) },
      },
    } as never);
  });

  it("conta com fator, navegador sem confiança: pede o código", async () => {
    const { signInWithPassword } = await import("./signInWithPassword");
    const r = await signInWithPassword({ email: "dono@example.com", password: "senha-certa-123" });
    expect(r?.error).toBe("mfa_required");
  });

  it("conta com fator, navegador confiável: entra sem o código, com a sessão NOVA", async () => {
    vi.mocked(reconhecerDispositivoConfiavel).mockResolvedValueOnce(true);
    const { signInWithPassword } = await import("./signInWithPassword");
    await signInWithPassword({ email: "dona@example.com", password: "senha-certa-123" }, "/app/inbox");
    expect(vi.mocked(reconhecerDispositivoConfiavel)).toHaveBeenCalledWith("u1", "f1", "jwt-novo");
    expect(vi.mocked(redirect)).toHaveBeenCalledWith("/app/inbox");
  });
});
