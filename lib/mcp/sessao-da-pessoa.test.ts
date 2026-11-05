import { beforeEach, describe, expect, it, vi } from "vitest";

const inserir = vi.fn();
const verifyOtp = vi.fn();

vi.mock("@/lib/env", () => ({
  env: { NEXT_PUBLIC_SUPABASE_URL: "http://sb", NEXT_PUBLIC_SUPABASE_ANON_KEY: "anon", SUPABASE_SERVER_URL: undefined },
}));
vi.mock("@/lib/supabase/fetch-do-servidor", () => ({ fetchDoServidor: () => fetch }));
vi.mock("@/lib/supabase/url-do-servidor", () => ({ urlDoSupabaseNoServidor: () => "http://sb" }));
vi.mock("@supabase/supabase-js", () => ({
  createClient: () => ({ auth: { verifyOtp } }),
}));
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    auth: {
      admin: {
        getUserById: async () => ({ data: { user: { email: "p@teste.invalid" } }, error: null }),
        generateLink: async () => ({ data: { properties: { hashed_token: "h" } }, error: null }),
      },
    },
    from: () => ({
      delete: () => ({ eq: () => ({ lt: async () => ({ error: null }) }) }),
      insert: (linha: unknown) => inserir(linha),
    }),
  }),
}));

import { clienteDaPessoa, esquecerSessao, SessaoDaPessoaError } from "./sessao-da-pessoa";

function jwt(claims: object): string {
  return `h.${Buffer.from(JSON.stringify(claims)).toString("base64url")}.s`;
}

describe("sessão do token de uso", () => {
  beforeEach(() => {
    inserir.mockReset();
    verifyOtp.mockReset();
    esquecerSessao("u1");
  });

  it("registra a sessão aberta, que é o que a policy mfa_provada aceita", async () => {
    inserir.mockResolvedValue({ error: null });
    verifyOtp.mockResolvedValue({
      data: { session: { access_token: jwt({ session_id: "s1" }), expires_at: 2_000_000_000, user: { id: "u1" } } },
      error: null,
    });
    await clienteDaPessoa("u1", 0);
    expect(inserir).toHaveBeenCalledWith(expect.objectContaining({ session_id: "s1", user_id: "u1" }));
  });

  it("não entrega sessão que não conseguiu registrar", async () => {
    inserir.mockResolvedValue({ error: { message: "falhou" } });
    verifyOtp.mockResolvedValue({
      data: { session: { access_token: jwt({ session_id: "s2" }), expires_at: 2_000_000_000, user: { id: "u1" } } },
      error: null,
    });
    await expect(clienteDaPessoa("u1", 0)).rejects.toBeInstanceOf(SessaoDaPessoaError);
  });
});
