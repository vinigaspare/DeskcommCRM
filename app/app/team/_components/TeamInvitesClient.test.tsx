/**
 * Os convites só aparecem depois que a lista de membros, acima deles, chegou.
 *
 * Sem isso, o menu Ações podia abrir com a seção de cima ainda em "Carregando…".
 * A lista chegava, a linha descia para baixo da dobra levando o menu junto, e a
 * trava de rolagem do menu impedia de alcançar "Revogar". Foi a falha do caso 15
 * de `tests/e2e/invite-lifecycle.spec.ts`, em janela de 720 px.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

import type { TeamInvite } from "@/hooks/team/useTeamInvites";

vi.mock("@/lib/api/client", () => ({
  apiClient: { get: vi.fn(), post: vi.fn(), patch: vi.fn(), delete: vi.fn() },
}));
vi.mock("sonner", () => ({
  toast: { error: vi.fn(), warning: vi.fn(), info: vi.fn(), success: vi.fn() },
}));

import { apiClient } from "@/lib/api/client";
import { TeamInvitesClient } from "./TeamInvitesClient";

const CONVITE: TeamInvite = {
  id: "convite-1",
  organization_id: "org-1",
  email: "convidado@teste.test",
  role: "agent",
  interface_settings: { preset: "completa" },
  invited_by: null,
  inviter_name: "Admin",
  email_dispatched: true,
  created_at: "2026-11-07T12:00:00Z",
  last_sent_at: "2026-11-07T12:00:00Z",
  resend_count: 0,
  expires_at: "2026-11-08T12:00:00Z",
  accepted_at: null,
  revoked_at: null,
  status: "pendente",
  accept_url: null,
};

/** Responde os convites na hora e deixa a lista de membros nas mãos do teste. */
function apiComMembrosEmEspera() {
  let resolverMembros!: (v: { data: unknown[] }) => void;
  let recusarMembros!: (e: Error) => void;
  const membros = new Promise((resolve, reject) => {
    resolverMembros = resolve;
    recusarMembros = reject;
  });
  vi.mocked(apiClient.get).mockImplementation((url: string) =>
    url === "/api/v1/team/invites"
      ? (Promise.resolve({ data: [CONVITE] }) as never)
      : (membros as never),
  );
  return { resolverMembros, recusarMembros };
}

function renderizar() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <TeamInvitesClient canManage />
    </QueryClientProvider>,
  );
}

describe("TeamInvitesClient: a linha não aparece antes da lista de membros", () => {
  beforeEach(() => {
    vi.mocked(apiClient.get).mockReset();
  });

  it("com os convites prontos e os membros em espera, não há linha nem menu", async () => {
    const { resolverMembros } = apiComMembrosEmEspera();
    renderizar();

    await waitFor(() =>
      expect(apiClient.get).toHaveBeenCalledWith("/api/v1/team/invites"),
    );
    // Dá tempo de a resposta dos convites virar tela, se fosse virar.
    await new Promise((r) => setTimeout(r, 30));
    expect(screen.queryByText(CONVITE.email)).toBeNull();
    expect(screen.queryByRole("button", { name: "Ações" })).toBeNull();
    expect(screen.getByText("Carregando…")).toBeInTheDocument();

    resolverMembros({ data: [] });
    expect(await screen.findByText(CONVITE.email)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Ações" })).toBeInTheDocument();
  });

  it("se a lista de membros falhar, os convites aparecem assim mesmo", async () => {
    const { recusarMembros } = apiComMembrosEmEspera();
    renderizar();

    recusarMembros(new Error("falhou"));
    expect(await screen.findByText(CONVITE.email)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Ações" })).toBeInTheDocument();
  });
});
