/**
 * Sugestões da IA (base E, Etapa 6): cada sugestão é um cartão para decidir.
 *
 * O desenho mudou; a decisão não. Aprovar e ignorar chamam a MESMA mutação, com
 * o `seq` da proposta (a trava que impede aprovar um texto que já mudou), e
 * quem não pode decidir vê o cartão com os botões desligados.
 */
import { fireEvent, render, screen, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const decidir = vi.fn();
const estado = vi.hoisted(() => ({
  isLoading: false,
  pending: [] as unknown[],
  history: [] as unknown[],
}));

vi.mock("@/hooks/i18n/useT", () => ({ useT: () => (s: string) => s }));
vi.mock("@/hooks/i18n/useLocaleDeData", () => ({ useLocaleDeData: () => undefined }));
vi.mock("@/hooks/leads/useProposals", () => ({
  useProposals: () => ({
    isLoading: estado.isLoading,
    data: estado.isLoading ? undefined : { pending: estado.pending, history: estado.history },
  }),
  useDecidirProposta: () => ({ mutate: decidir, isPending: false }),
}));

import { ProposalsList } from "@/app/app/ai/proposals/_components/ProposalsList";

const PROPOSTA = {
  lead_id: "lead-1",
  lead_title: "Negócio de demonstração",
  stage_name: "Etapa fictícia",
  contact_name: "Contato fictício",
  next_action: "Retomar a conversa amanhã cedo",
  seq: 7,
  proposed_at: "2026-10-22T15:00:00Z",
};

beforeEach(() => {
  decidir.mockClear();
  estado.isLoading = false;
  estado.pending = [PROPOSTA];
  estado.history = [];
});

describe("Sugestões da IA em cartões", () => {
  it("o cartão mostra o negócio, o contato, a etapa e o que a IA sugere", () => {
    render(<ProposalsList canDecide />);
    const cartao = screen.getByTestId("sugestao");
    expect(within(cartao).getByText("Negócio de demonstração")).toBeInTheDocument();
    expect(within(cartao).getByText("Contato fictício")).toBeInTheDocument();
    expect(within(cartao).getByText("Etapa fictícia")).toBeInTheDocument();
    expect(within(cartao).getByText("Retomar a conversa amanhã cedo")).toBeInTheDocument();
  });

  it("aprovar e ignorar decidem pela mesma chamada, com o seq da proposta", () => {
    render(<ProposalsList canDecide />);
    fireEvent.click(
      screen.getByRole("button", { name: "Aprovar: Retomar a conversa amanhã cedo" }),
    );
    expect(decidir).toHaveBeenLastCalledWith({ leadId: "lead-1", decision: "approve", seq: 7 });
    fireEvent.click(
      screen.getByRole("button", { name: "Ignorar: Retomar a conversa amanhã cedo" }),
    );
    expect(decidir).toHaveBeenLastCalledWith({ leadId: "lead-1", decision: "dismiss", seq: 7 });
  });

  it("quem não pode decidir vê a sugestão com os botões desligados", () => {
    render(<ProposalsList canDecide={false} />);
    expect(screen.getByRole("button", { name: /^Aprovar/ })).toBeDisabled();
    expect(screen.getByRole("button", { name: /^Ignorar/ })).toBeDisabled();
  });

  it("sem sugestão, o vazio diz o que vai aparecer ali", () => {
    estado.pending = [];
    render(<ProposalsList canDecide />);
    // A tela é "Sugestões da IA": o vazio fala em sugestão (revisão visual, lote 2).
    expect(screen.getByText("Nenhuma sugestão esperando você")).toBeInTheDocument();
    expect(screen.queryByTestId("sugestao")).toBeNull();
  });

  it("carregando, o esqueleto ocupa o lugar dos cartões", () => {
    estado.isLoading = true;
    render(<ProposalsList canDecide />);
    expect(screen.getByTestId("sugestoes-carregando")).toHaveAttribute("aria-busy", "true");
  });
});
