/**
 * Duas regras do login que a trilha de auditoria e o contador de falhas cobram.
 *
 * 1. A recusa por teto vale a cada pedido, mas só a PRIMEIRA recusa da janela
 *    por origem escreve `auth.login_rate_limited`. Uma linha permanente por
 *    pedido recusado deixava quem está barrado encher a auditoria.
 * 2. Só a credencial recusada debita o contador da conta. O provedor fora do ar
 *    ou com o próprio limite estourado volta código próprio e não tranca a dona.
 *
 * O limitador é o de verdade (em memória); o GoTrue é dublê.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

import { headers } from "next/headers";
import { createClient } from "@/lib/supabase/server";
import { audit } from "@/lib/audit";

vi.mock("next/headers", () => ({ headers: vi.fn() }));
vi.mock("@/lib/supabase/server", () => ({ createClient: vi.fn() }));
vi.mock("@/lib/audit", async (orig) => ({
  ...(await orig<Record<string, unknown>>()),
  audit: vi.fn(async () => undefined),
}));
vi.mock("next/navigation", () => ({ redirect: vi.fn() }));
vi.mock("@/lib/auth/dispositivo-confiavel", () => ({ reconhecerDispositivoConfiavel: vi.fn(async () => false) }));

type Resposta = { data: { user: null; session: null }; error: Record<string, unknown> | null };
const signIn = vi.fn<(..._: unknown[]) => Promise<Resposta>>();

function comIp(ip: string) {
  vi.mocked(headers).mockResolvedValue({
    get: (k: string) => (k === "x-forwarded-for" ? ip : null),
  } as never);
}

function provedorResponde(erro: Record<string, unknown> | null) {
  signIn.mockResolvedValue({ data: { user: null, session: null }, error: erro });
}

const acoes = () => vi.mocked(audit).mock.calls.map(([e]) => (e as { action: string }).action);

beforeEach(() => {
  vi.resetModules();
  vi.mocked(audit).mockClear();
  signIn.mockReset();
  vi.mocked(createClient).mockResolvedValue({
    auth: { signInWithPassword: signIn, mfa: { listFactors: vi.fn(async () => ({ data: { totp: [] } })) } },
  } as never);
});

describe("login: auditoria da recusa por teto", () => {
  it("dez pedidos recusados na mesma janela gravam uma linha só", async () => {
    const { signInWithPassword } = await import("./signInWithPassword");
    comIp("203.0.113.21");
    provedorResponde({ message: "Invalid login credentials", status: 400, code: "invalid_credentials" });
    const input = { email: "barrada@example.com", password: "senha-errada-123" };

    const resultados = [];
    for (let i = 0; i < 15; i++) resultados.push(await signInWithPassword(input));

    // 5 falhas chegam ao provedor; as outras 10 são recusadas pelo teto.
    expect(resultados.filter((r) => r.error === "rate_limited")).toHaveLength(10);
    expect(acoes().filter((a) => a === "auth.login_rate_limited")).toHaveLength(1);
    expect(acoes().filter((a) => a === "auth.login_failed")).toHaveLength(5);
  });

  it("outra origem barrada na mesma janela também fica registrada", async () => {
    const { signInWithPassword } = await import("./signInWithPassword");
    provedorResponde({ message: "Invalid login credentials", status: 400, code: "invalid_credentials" });
    for (const ip of ["203.0.113.31", "198.51.100.32"]) {
      comIp(ip);
      for (let i = 0; i < 7; i++) await signInWithPassword({ email: "outra@example.com", password: "senha-errada-123" });
    }
    expect(acoes().filter((a) => a === "auth.login_rate_limited")).toHaveLength(2);
  });
});

describe("login: só a credencial recusada debita a conta", () => {
  it.each([
    ["GoTrue fora (503)", { message: "Service Unavailable", status: 503, name: "AuthRetryableFetchError" }, "provider_unavailable"],
    ["erro interno (500)", { message: "Internal Server Error", status: 500 }, "provider_unavailable"],
    ["rede caiu (status 0)", { message: "fetch failed", status: 0, name: "AuthRetryableFetchError" }, "provider_unavailable"],
    ["limite do provedor (429)", { message: "Too many requests", status: 429, code: "over_request_rate_limit" }, "rate_limited"],
  ])("%s não tranca a dona, que entra quando o provedor volta", async (_nome, erro, codigo) => {
    const { signInWithPassword } = await import("./signInWithPassword");
    comIp("203.0.113.41");
    provedorResponde(erro);
    const input = { email: "dona@example.com", password: "senha-certa-123" };

    for (let i = 0; i < 8; i++) expect((await signInWithPassword(input)).error).toBe(codigo);

    // O provedor voltou e a senha é a certa: a conta não ficou trancada.
    const rl = await import("@/lib/auth/rate-limit");
    expect(await rl.contaBloqueadaPorFalhas("dona@example.com", rl.AUTH_LIMITS.login)).toBe(false);
    expect(signIn).toHaveBeenCalledTimes(8);
  });

  it("a credencial recusada segue debitando, com e sem o código novo do GoTrue", async () => {
    const { signInWithPassword } = await import("./signInWithPassword");
    comIp("203.0.113.51");
    provedorResponde({ message: "Invalid login credentials", status: 400, code: "invalid_credentials" });
    for (let i = 0; i < 3; i++) await signInWithPassword({ email: "chute@example.com", password: "senha-errada-123" });
    provedorResponde({ message: "Invalid login credentials", status: 400 });
    for (let i = 0; i < 2; i++) await signInWithPassword({ email: "chute@example.com", password: "senha-errada-123" });

    const rl = await import("@/lib/auth/rate-limit");
    expect(await rl.contaBloqueadaPorFalhas("chute@example.com", rl.AUTH_LIMITS.login)).toBe(true);
  });

  it("e-mail não confirmado não é chute de senha: não debita", async () => {
    const { signInWithPassword } = await import("./signInWithPassword");
    comIp("203.0.113.61");
    provedorResponde({ message: "Email not confirmed", status: 400, code: "email_not_confirmed" });
    for (let i = 0; i < 6; i++) {
      expect((await signInWithPassword({ email: "nova@example.com", password: "senha-certa-123" })).error).toBe("invalid_credentials");
    }
    const rl = await import("@/lib/auth/rate-limit");
    expect(await rl.contaBloqueadaPorFalhas("nova@example.com", rl.AUTH_LIMITS.login)).toBe(false);
  });
});
