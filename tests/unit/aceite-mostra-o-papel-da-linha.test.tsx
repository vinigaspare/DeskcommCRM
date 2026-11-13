/**
 * A TELA DE ACEITE MOSTRA O PAPEL DO CONVITE DE AGORA (lote 6).
 *
 * O aceite tira o papel da linha em `team_invites`, não do token. Reconvidar o
 * mesmo e-mail com outro papel renova a linha, e o link do primeiro envio passa
 * a valer pelo papel novo; a tela precisa dizer o mesmo papel que o aceite vai
 * gravar. Sem linha aberta, o link não vale e a tela diz isso antes do botão.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";

const h = vi.hoisted(() => ({ linha: null as Record<string, unknown> | null }));

vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    auth: { getUser: async () => ({ data: { user: { id: "fb600000-0000-4000-8000-000000000041", email: "pessoa@example.test" } } }) },
  }),
}));
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    from: () => {
      const c: Record<string, unknown> = {};
      c.select = () => c;
      c.eq = () => c;
      c.maybeSingle = async () => ({ data: h.linha, error: null });
      return c;
    },
  }),
}));
vi.mock("@/lib/auth/rate-limit", () => ({ authRateLimited: async () => false, AUTH_LIMITS: { invite_accept: {} } }));
vi.mock("@/lib/i18n/idiomaAnonimo", () => ({ idiomaDoVisitante: async () => "pt-BR" }));
vi.mock("@/lib/auth/invite-token", () => ({
  verifyInviteToken: () => ({
    invite_id: "fb600000-0000-4000-8000-000000000042",
    organization_id: "fb600000-0000-4000-8000-000000000043",
    email: "pessoa@example.test",
    role: "admin",
    exp: Math.floor(Date.now() / 1000) + 3600,
  }),
}));
vi.mock("@/app/team/accept-invite/[token]/AcceptInviteForm", () => ({
  AcceptInviteForm: () => <button>aceitar</button>,
}));

async function tela(): Promise<string> {
  const Page = (await import("@/app/team/accept-invite/[token]/page")).default;
  return renderToStaticMarkup(await Page({ params: Promise.resolve({ token: "t" }) }));
}

beforeEach(() => {
  h.linha = {
    email: "pessoa@example.test",
    role: "agent",
    interface_settings: { preset: "completa" },
    invited_by: null,
    expires_at: new Date(Date.now() + 3600_000).toISOString(),
    accepted_at: null,
    accepted_by: null,
    revoked_at: null,
  };
});

describe("tela de aceite", () => {
  it("mostra o papel da linha (agent), não o do token (admin)", async () => {
    const html = await tela();
    expect(html).toContain("<strong>agent</strong>");
    expect(html).not.toContain("<strong>admin</strong>");
    expect(html).toContain("aceitar");
  });

  it("sem linha aberta, o link não vale e o botão não aparece", async () => {
    h.linha = null;
    const html = await tela();
    expect(html).toContain("Convite inválido ou expirado");
    expect(html).not.toContain("aceitar");
  });
});
