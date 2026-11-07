/**
 * O Copiloto só aparece para quem a rota atende. Ela exige `agent`: para quem só lê,
 * inclusive em suporte, o painel mostrava "Não foi possível carregar o Copiloto" e
 * a tela fazia um pedido que sempre volta 403.
 */
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { auth, get } = vi.hoisted(() => ({
  auth: { activeOrg: { orgId: "o1", name: "Org", role: "agent" as string } as { orgId: string; name: string; role: string } | null },
  get: vi.fn(),
}));

vi.mock("@/hooks/auth/AuthProvider", () => ({ useAuth: () => auth }));
vi.mock("@/hooks/i18n/useT", () => ({ useT: () => (s: string) => s }));
vi.mock("@/hooks/i18n/useLocaleDeData", () => ({ useTagDeIdioma: () => "pt-BR" }));
vi.mock("@/lib/api/client", () => ({ apiClient: { get } }));

import { Copiloto } from "./Copiloto";

function montar() {
  const cliente = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={cliente}>{children}</QueryClientProvider>
  );
  return render(<Copiloto conversationId="c1" />, { wrapper });
}

beforeEach(() => {
  get.mockReset();
  get.mockResolvedValue({ data: { resumo: null, proximo_passo: null, anotado_em: null } });
});
afterEach(cleanup);

describe("Copiloto por papel", () => {
  it("quem só lê não vê o bloco nem faz o pedido", () => {
    auth.activeOrg = { orgId: "o1", name: "Org", role: "viewer" };
    montar();
    expect(screen.queryByTestId("copiloto")).toBeNull();
    expect(get).not.toHaveBeenCalled();
  });

  it("quem atende vê o bloco", async () => {
    auth.activeOrg = { orgId: "o1", name: "Org", role: "agent" };
    montar();
    expect(screen.getByTestId("copiloto")).toBeTruthy();
    await waitFor(() => expect(screen.getByText("A IA ainda não anotou nada nesta conversa.")).toBeTruthy());
  });
});
