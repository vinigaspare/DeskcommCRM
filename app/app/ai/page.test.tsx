import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

const { requireAuthMock, resolveActiveOrgMock } = vi.hoisted(() => ({
  requireAuthMock: vi.fn(),
  resolveActiveOrgMock: vi.fn(),
}));

vi.mock("@/lib/auth/server", () => ({
  requireAuth: requireAuthMock,
  resolveActiveOrg: resolveActiveOrgMock,
}));

vi.mock("@/lib/instalacao/modulos", () => ({ modulosLigados: vi.fn().mockResolvedValue([]) }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => ({}) }));
// Nautilus (Etapa 9): a página lê a chave interface_nova da empresa; aqui ela vem desligada.
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: { settings: {} }, error: null }) }) }) }),
  }),
}));

vi.mock("@/components/shell/NavHub", () => ({
  NavHub: ({ locale }: { locale?: string }) => <div data-testid="ai-hub" data-locale={locale} />,
}));

import AiHubPage from "./page";

afterEach(cleanup);

describe("AiHubPage", () => {
  it("entrega ao hub o idioma resolvido para a pessoa e a organização", async () => {
    requireAuthMock.mockResolvedValue({
      idioma: "es",
      is_platform_admin: false,
      support: false,
    });
    resolveActiveOrgMock.mockResolvedValue({ role: "admin", interface_settings: undefined });

    render(await AiHubPage());

    expect(screen.getByTestId("ai-hub")).toHaveAttribute("data-locale", "es");
  });
});
