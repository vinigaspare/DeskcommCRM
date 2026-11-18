import { render, screen, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { describe, expect, it, vi } from "vitest";
import type * as UseCasesModule from "@/hooks/ai/useCases";

const useCasesMock = vi.fn();
vi.mock("@/hooks/ai/useCases", async () => {
  const actual = await vi.importActual<typeof UseCasesModule>("@/hooks/ai/useCases");
  return { ...actual, useCases: (...args: unknown[]) => useCasesMock(...args) };
});

// CaseDetail é testado à parte; aqui só a lista importa.
vi.mock("@/app/app/ai/cases/_components/CaseDetail", () => ({
  CaseDetail: () => null,
}));

import { CaseList } from "@/app/app/ai/cases/_components/CaseList";

function wrap(ui: React.ReactNode) {
  return <QueryClientProvider client={new QueryClient()}>{ui}</QueryClientProvider>;
}

describe("CaseList", () => {
  it("renderiza os casos com o rótulo pt-br do status (nunca o enum cru)", () => {
    useCasesMock.mockReturnValue({
      isLoading: false,
      data: {
        open_count: 2,
        cases: [
          {
            id: "case-1",
            title: "Cliente pede desconto acima do permitido",
            summary: "Quer 30% de desconto",
            blocker: "Fora da política de descontos",
            status: "awaiting_human",
            opened_at: new Date().toISOString(),
            conversation_id: "conv-1",
            contact_name: "Maria Silva",
            contact_phone: "+5511999990000",
          },
          {
            id: "case-2",
            title: "Aguardando CPF do cliente",
            summary: "Precisa do CPF pra emitir nota",
            blocker: "Não tem o CPF",
            status: "awaiting_lead",
            opened_at: new Date().toISOString(),
            conversation_id: "conv-2",
            contact_name: "João Souza",
            contact_phone: "+5511988880000",
          },
        ],
      },
    });

    render(wrap(<CaseList />));

    expect(screen.getByText("Cliente pede desconto acima do permitido")).toBeInTheDocument();
    // Base E: a situação é o título da COLUNA (e a aba do celular), não mais um
    // selo em cada linha. Cada caso mora na coluna da situação dele.
    const colunas = screen.getByTestId("case-list").querySelectorAll<HTMLElement>("[data-coluna]");
    expect([...colunas].map((c) => c.dataset.coluna)).toEqual(["voce", "cliente", "concluidos"]);
    const [voce, cliente, concluidos] = [...colunas] as [HTMLElement, HTMLElement, HTMLElement];
    expect(within(voce).getByRole("heading", { name: "Aguardando você" })).toBeInTheDocument();
    expect(within(voce).getByText("Cliente pede desconto acima do permitido")).toBeInTheDocument();
    expect(within(voce).queryByText("Aguardando CPF do cliente")).not.toBeInTheDocument();
    expect(within(cliente).getByRole("heading", { name: "Aguardando o cliente" })).toBeInTheDocument();
    expect(within(cliente).getByText("Aguardando CPF do cliente")).toBeInTheDocument();
    // Caso aberto não aparece em "Concluídos", mesmo que a consulta dos
    // fechados o devolva: quem decide a coluna é a situação.
    expect(within(concluidos).queryAllByTestId("case-item")).toHaveLength(0);
    expect(screen.queryByText("awaiting_human")).not.toBeInTheDocument();
    expect(screen.queryByText("awaiting_lead")).not.toBeInTheDocument();
  });

  it("estado vazio ensina o que é um caso", () => {
    useCasesMock.mockReturnValue({
      isLoading: false,
      data: { open_count: 0, cases: [] },
    });

    render(wrap(<CaseList />));

    expect(screen.getByText("Nenhum caso aberto")).toBeInTheDocument();
    expect(screen.getByText(/quando a ia precisar de você/i)).toBeInTheDocument();
  });
});
