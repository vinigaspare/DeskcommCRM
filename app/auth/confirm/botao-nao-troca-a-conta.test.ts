/**
 * O botão "Continuar" não troca a conta de quem está no navegador.
 *
 * Gastar o `token_hash` grava neste navegador a sessão da conta dona do token.
 * Por isso, antes de chamar o provedor:
 *  - pedido de outro site (`Sec-Fetch-Site` ou `Origin` alheios) volta para a
 *    tela de confirmação sem gastar o token;
 *  - navegador já conectado volta para a tela de confirmação sem gastar o
 *    token, e a tela diz com qual conta está conectado (decisão do dono).
 * O botão da própria tela, sem sessão, segue gastando o token como antes.
 *
 * E o nascimento da empresa por esta rota tem o mesmo teto por IP do cadastro
 * pela tela: passado o teto, a empresa não nasce aqui e a pessoa segue para
 * `/get-started`.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

import { audit } from "@/lib/audit";
import { decidirConviteDoSignup } from "@/lib/auth/convite-no-signup";
import { ensureTenantForUser } from "@/lib/auth/provision";
import { createClient } from "@/lib/supabase/server";

vi.mock("@/lib/supabase/server", () => ({ createClient: vi.fn() }));
vi.mock("@/lib/auth/aplicar-convite", () => ({ aplicarConvite: vi.fn() }));
vi.mock("@/lib/auth/convite-no-signup", () => ({ decidirConviteDoSignup: vi.fn() }));
vi.mock("@/lib/auth/provision", () => ({ ensureTenantForUser: vi.fn(async () => undefined) }));
vi.mock("@/lib/auth/politica-de-cadastro", () => ({ modoDeCadastro: vi.fn(async () => "aberto") }));
vi.mock("@/lib/audit", () => ({ audit: vi.fn(async () => undefined) }));
vi.mock("@/lib/env", () => ({ env: { NEXT_PUBLIC_APP_URL: "https://crm.exemplo.com.br" } }));

const DONA_DO_TOKEN = { id: "fa500000-0000-4000-8000-0000000000a1", email: "dona-do-link@example.com" };
const CONECTADA = { id: "fa500000-0000-4000-8000-0000000000b2", email: "conectada@example.com" };

function supabase(conectado: unknown) {
  const s = {
    auth: {
      verifyOtp: vi.fn(async () => ({ data: { user: DONA_DO_TOKEN }, error: null })),
      exchangeCodeForSession: vi.fn(),
      getUser: vi.fn(async () => ({ data: { user: conectado } })),
    },
  };
  vi.mocked(createClient).mockResolvedValue(s as unknown as Awaited<ReturnType<typeof createClient>>);
  return s;
}

function botao(cabecalhos: Record<string, string> = {}, campos = "type=recovery&token_hash=tok-abc") {
  return new NextRequest("https://crm.exemplo.com.br/auth/confirm", {
    method: "POST",
    body: new URLSearchParams(campos),
    headers: { "content-type": "application/x-www-form-urlencoded", ...cabecalhos },
  });
}

function destino(res: Response): string {
  const u = new URL(res.headers.get("location") ?? "");
  return u.pathname + u.search;
}

const motivos = () =>
  vi.mocked(audit).mock.calls.map(([e]) => (e as { metadata?: { reason?: string } }).metadata?.reason);

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(decidirConviteDoSignup).mockReturnValue({ tipo: "provisionar" });
});

describe("POST /auth/confirm: de onde veio o pedido", () => {
  it.each([
    ["Sec-Fetch-Site cross-site", { "sec-fetch-site": "cross-site" }],
    ["Sec-Fetch-Site same-site (subdomínio)", { "sec-fetch-site": "same-site" }],
    ["Origin de outro site", { origin: "https://outro.example" }],
    ["Origin nula", { origin: "null" }],
  ])("%s: não gasta o token e volta para a tela de confirmação", async (_nome, cabecalhos) => {
    const s = supabase(null);
    const { POST } = await import("./route");
    const res = await POST(botao(cabecalhos));

    expect(s.auth.verifyOtp).not.toHaveBeenCalled();
    expect(res.status).toBe(303);
    expect(destino(res)).toBe("/login/continuar?type=recovery&token_hash=tok-abc");
    expect(motivos()).toContain("outra_origem");
  });

  it("o botão da própria tela, sem sessão, gasta o token como antes", async () => {
    const s = supabase(null);
    const { POST } = await import("./route");
    const res = await POST(botao({ "sec-fetch-site": "same-origin", origin: "https://crm.exemplo.com.br" }));

    expect(s.auth.verifyOtp).toHaveBeenCalledTimes(1);
    expect(destino(res)).toBe("/login/reset");
  });

  it("navegador sem os dois cabeçalhos (app de e-mail antigo) segue", async () => {
    const s = supabase(null);
    const { POST } = await import("./route");
    const res = await POST(botao());

    expect(s.auth.verifyOtp).toHaveBeenCalledTimes(1);
    expect(destino(res)).toBe("/login/reset");
  });
});

describe("POST /auth/confirm: navegador já conectado", () => {
  it("não gasta o token nem troca a sessão; volta para a tela que mostra a conta", async () => {
    const s = supabase(CONECTADA);
    const { POST } = await import("./route");
    const res = await POST(botao({ "sec-fetch-site": "same-origin" }));

    expect(s.auth.verifyOtp).not.toHaveBeenCalled();
    expect(destino(res)).toBe("/login/continuar?type=recovery&token_hash=tok-abc");
    expect(vi.mocked(audit)).toHaveBeenCalledWith(
      expect.objectContaining({ action: "auth.email_link_rejected", actorUserId: CONECTADA.id }),
    );
  });
});

describe("/auth/confirm: teto do nascimento da empresa", () => {
  it("passado o teto do cadastro por IP, a empresa não nasce aqui", async () => {
    supabase(null);
    const { POST } = await import("./route");
    const ip = { "x-forwarded-for": "203.0.113.150", "sec-fetch-site": "same-origin" };

    const destinos: string[] = [];
    for (let i = 0; i < 21; i++) destinos.push(destino(await POST(botao(ip, "type=signup&token_hash=tok-cad"))));

    // AUTH_LIMITS.signup.ip = 20 por hora: as 20 primeiras provisionam.
    expect(vi.mocked(ensureTenantForUser)).toHaveBeenCalledTimes(20);
    expect(destinos.slice(0, 20)).toEqual(Array(20).fill("/onboarding/welcome"));
    expect(destinos[20]).toBe("/get-started");
  });
});
