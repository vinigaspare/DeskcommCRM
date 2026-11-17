// app/app/comandas/_client.test.tsx
//
// O desenho novo do balcão (base E): a lista é recortada por situação, e os
// atendimentos sem comanda viram uma faixa de aviso que abre a lista em gaveta.
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const api = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn(), patch: vi.fn(), delete: vi.fn() }));
vi.mock("@/lib/api/client", () => ({ apiClient: api }));
vi.mock("@/hooks/i18n/useT", () => ({ useT: () => (s: string) => s }));
vi.mock("@/components/feedback/ApiErrorToast", () => ({ showApiError: vi.fn() }));

import { Comandas } from "./_client";

const comanda = (number: number, status: "open" | "finalized" | "cancelled") => ({
  id: `c${number}`,
  number,
  status,
  contact_id: null,
  discount_cents: 0,
  total_cents: 1000 * number,
  currency: "BRL",
  notes: null,
  finalized_at: null,
  reversed_at: null,
  sale_items: [],
});

const PENDENTE = {
  appointment_id: "ag-1",
  title: "Atendimento",
  starts_at: "2026-09-01T10:00:00Z",
  contact_id: null,
  service_name: "Corte",
  suggested_price_cents: 5000,
};

function montar(pendentes: unknown[] = []) {
  api.get.mockImplementation(async (url: string) => {
    if (url === "/api/v1/financeiro/comandas") {
      return { data: [comanda(3, "open"), comanda(2, "finalized"), comanda(1, "cancelled")] };
    }
    if (url === "/api/v1/financeiro/comandas/pendentes") return { data: pendentes };
    return { data: [] };
  });
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <Comandas podeLancar podeEstornar moedaDaOrg="BRL" />
    </QueryClientProvider>,
  );
}

beforeEach(() => vi.clearAllMocks());

describe("balcão de comandas no desenho novo", () => {
  it("abre nas comandas abertas e troca de situação pelo controle", async () => {
    const { container } = montar();
    expect(container.querySelector("h1")).toBeNull();

    expect(await screen.findByTestId("comanda-3")).toBeInTheDocument();
    expect(screen.queryByTestId("comanda-2")).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "Finalizadas" }));
    expect(screen.getByTestId("comanda-2")).toBeInTheDocument();
    expect(screen.queryByTestId("comanda-3")).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "Canceladas" }));
    expect(within(screen.getByTestId("comanda-1")).getByText("Cancelada")).toBeInTheDocument();
  });

  it("sem atendimento pendente não há faixa de aviso", async () => {
    montar();
    await screen.findByTestId("comanda-3");
    expect(screen.queryByTestId("abrir-pendentes")).toBeNull();
  });

  it("a faixa conta os atendimentos sem comanda e abre a lista para marcar", async () => {
    montar([PENDENTE]);
    const abrir = await screen.findByTestId("abrir-pendentes");
    expect(screen.getByText("Atendimentos sem comanda: 1.")).toBeInTheDocument();
    // Nada é faturado pela faixa: a lista só aparece depois do clique.
    expect(screen.queryByTestId("pendente-ag-1")).toBeNull();

    fireEvent.click(abrir);

    const gaveta = within(screen.getByRole("dialog", { name: "Atendimentos sem comanda" }));
    expect(gaveta.getByTestId("pendente-ag-1")).not.toBeChecked();
    expect(gaveta.getByTestId("faturar-lote")).toBeDisabled();
    expect(api.post).not.toHaveBeenCalled();
  });
});
