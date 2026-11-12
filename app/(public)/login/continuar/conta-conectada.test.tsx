/**
 * A tela de confirmação do link diz com qual conta o navegador está conectado.
 *
 * Com sessão aberta, o botão "Continuar" sai da tela: ele trocaria a conta deste
 * navegador pela dona do link. No lugar, a conta conectada e um Sair que volta
 * para a mesma tela com o mesmo link (decisão do dono do produto). Sem sessão,
 * a tela é a de sempre.
 */
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({ user: null as null | { email?: string | null; user_metadata?: Record<string, unknown> } }));

vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({ auth: { getUser: async () => ({ data: { user: h.user } }) } }),
}));
vi.mock("@/lib/i18n/idiomaAnonimo", () => ({ idiomaDoVisitante: async () => "pt-BR" }));
vi.mock("@/app/actions/auth/signOut", () => ({ sairParaAbrirOLink: async () => undefined }));

async function tela() {
  const { default: ContinuarPage } = await import("./page");
  const el = await ContinuarPage({ searchParams: Promise.resolve({ token_hash: "tok-abc", type: "recovery" }) });
  return renderToStaticMarkup(el);
}

describe("/login/continuar", () => {
  it("sem sessão: mostra o botão Continuar com o link", async () => {
    h.user = null;
    const html = await tela();
    expect(html).toContain("Continuar");
    expect(html).toContain('action="/auth/confirm"');
    expect(html).not.toContain("conta-conectada");
  });

  it("conectado: mostra a conta, oferece Sair e não oferece Continuar", async () => {
    h.user = { email: "conectada@example.com", user_metadata: {} };
    const html = await tela();
    expect(html).toContain("conectada@example.com");
    expect(html).toContain("Sair");
    expect(html).not.toContain(">Continuar<");
    expect(html).not.toContain('action="/auth/confirm"');
    // O Sair leva o link junto, para a pessoa voltar à mesma tela depois.
    expect(html).toContain('value="tok-abc"');
    expect(html).toContain("Voltar para o app");
  });
});
