/**
 * Base E, Etapa 4: importações. A área de soltar o arquivo só ESCOLHE: o envio
 * continua sendo o botão "Importar", como antes. E o estado do lote aparece em
 * palavras de gente, com o que a tela não conhece mostrado como veio.
 */
import "@testing-library/jest-dom/vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/hooks/i18n/useT", () => ({ useT: () => (texto: string) => texto }));

import { ImportsListClient } from "./_client";

const LOTES = [
  {
    id: "l-1",
    filename: "empresas-campinas.xlsx",
    status: "completed",
    total_rows: 120,
    successful_rows: 112,
    failed_rows: 3,
    conflict_rows: 5,
    created_at: "2026-11-14T12:00:00Z",
    completed_at: null,
  },
  {
    id: "l-2",
    filename: "lista-feira.xlsx",
    status: "processing",
    total_rows: 300,
    successful_rows: 0,
    failed_rows: 0,
    conflict_rows: 0,
    created_at: "2026-11-16T12:00:00Z",
    completed_at: null,
  },
  {
    id: "l-3",
    filename: "antiga.csv",
    status: "estado_novo",
    total_rows: 1,
    successful_rows: 0,
    failed_rows: 0,
    conflict_rows: 0,
    created_at: "2026-11-01T12:00:00Z",
    completed_at: null,
  },
];

const buscar = vi.fn();
beforeEach(() => {
  buscar.mockReset();
  buscar.mockImplementation(async (_url: string, opcoes?: RequestInit) =>
    opcoes?.method === "POST"
      ? ({
          ok: true,
          json: async () => ({ data: { successful_rows: 2, conflict_rows: 1, failed_rows: 0 } }),
        } as Response)
      : ({ ok: true, json: async () => ({ data: LOTES }) } as Response),
  );
  vi.stubGlobal("fetch", buscar);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("importações (base E)", () => {
  it("a tabela mostra o estado do lote em palavras, e o desconhecido como veio", async () => {
    render(<ImportsListClient />);
    const concluida = await screen.findByRole("row", { name: /empresas-campinas\.xlsx/ });
    expect(within(concluida).getByText("Concluída")).toBeVisible();
    expect(within(concluida).getByRole("link", { name: "empresas-campinas.xlsx" })).toHaveAttribute(
      "href",
      "/app/imports/l-1",
    );
    expect(
      within(screen.getByRole("row", { name: /lista-feira/ })).getByText("Importando"),
    ).toBeVisible();
    expect(
      within(screen.getByRole("row", { name: /antiga\.csv/ })).getByText("estado_novo"),
    ).toBeVisible();
  });

  it("soltar o arquivo só escolhe; quem envia é o botão Importar", async () => {
    render(<ImportsListClient />);
    await screen.findByRole("row", { name: /empresas-campinas/ });
    expect(screen.queryByRole("button", { name: "Importar" })).toBeNull();
    const arquivo = new File(["empresa;cnpj"], "novas.csv", { type: "text/csv" });
    fireEvent.drop(screen.getByTestId("area-de-importacao"), {
      dataTransfer: { files: [arquivo] },
    });
    expect(await screen.findByText("novas.csv")).toBeVisible();
    expect(buscar.mock.calls.filter(([, o]) => o?.method === "POST")).toHaveLength(0);
    fireEvent.click(screen.getByRole("button", { name: "Importar" }));
    await waitFor(() =>
      expect(screen.getByRole("status")).toHaveTextContent(
        "Lote processado: 2 ok, 1 conflitos, 0 falhas.",
      ),
    );
    expect(buscar.mock.calls.filter(([, o]) => o?.method === "POST")).toHaveLength(1);
  });
});
