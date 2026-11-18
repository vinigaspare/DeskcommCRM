import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

import { FilterBar } from "./FilterBar";
import type { LeadFilters } from "@/lib/kanban/filters";
import type { Lead } from "@/lib/types/leads";

/**
 * A FAIXA DE FILTROS DO FUNIL CABE NUMA LINHA (revisão visual, lote 3).
 *
 * O desenho aprovado tem uma faixa só. O `FilterBar` põe na linha os filtros
 * que cabem, na ordem de prioridade, e o resto vai para o painel "Filtros".
 * O jsdom não tem layout: as larguras são fixadas aqui (grupo de 500px, cada
 * item com 150px), e com isso cabem três (500 - 8 de folga = 492 ≥ 3×150 + 2×8).
 */
vi.mock("@/hooks/auth/AuthProvider", () => ({ useUser: () => ({ id: "eu" }) }));
vi.mock("@/hooks/inbox/useAssignableMembers", () => ({ useAssignableMembers: () => ({ data: [] }) }));
vi.mock("@/hooks/kanban/useAssignableAgents", () => ({ useAssignableAgents: () => ({ data: [] }) }));
vi.mock("@/components/visoes/VisoesSalvas", () => ({ VisoesSalvas: () => null }));

const LEADS = [
  { id: "l-1", title: "A", stage_id: "e-1", status: "open", tags: ["vip"] },
] as unknown as Lead[];

const larguraOriginal = Object.getOwnPropertyDescriptor(HTMLElement.prototype, "offsetWidth");
const clienteOriginal = Object.getOwnPropertyDescriptor(Element.prototype, "clientWidth");

beforeEach(() => {
  Object.defineProperty(HTMLElement.prototype, "offsetWidth", { configurable: true, get: () => 150 });
  Object.defineProperty(Element.prototype, "clientWidth", {
    configurable: true,
    get(this: Element) {
      return this.getAttribute("data-testid") === "filtros-do-quadro" ? 500 : 0;
    },
  });
});

afterEach(() => {
  if (larguraOriginal) Object.defineProperty(HTMLElement.prototype, "offsetWidth", larguraOriginal);
  if (clienteOriginal) Object.defineProperty(Element.prototype, "clientWidth", clienteOriginal);
});

function montar(filters: LeadFilters = { status: "all" }) {
  const onChange = vi.fn();
  render(<FilterBar filters={filters} onChange={onChange} leads={LEADS} />);
  return { onChange };
}

describe("a faixa de filtros do funil", () => {
  it("põe na linha o que cabe, com os nomes do desenho", () => {
    montar();

    expect(screen.getByRole("searchbox", { name: "Buscar negócio pelo título" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Dona: todas" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Etiqueta" })).toBeTruthy();
    // Os nomes antigos não aparecem mais na faixa.
    expect(screen.queryByRole("button", { name: /^Responsável/ })).toBeNull();
    expect(screen.queryByRole("button", { name: /^Tag/ })).toBeNull();
  });

  it("o que não cabe sai da linha e mora no painel \"Filtros\"; nenhum filtro some", async () => {
    montar();

    // Fora da linha: invisível e fora da árvore de acessibilidade.
    expect(screen.queryByRole("button", { name: "Só atrasados" })).toBeNull();
    expect(screen.queryByRole("button", { name: /^Status:/ })).toBeNull();

    await userEvent.click(screen.getByRole("button", { name: "Filtros" }));

    const painel = screen.getByTestId("painel-de-filtros");
    expect(painel.textContent).toContain("Só atrasados");
    expect(painel.textContent).toContain("Status: Todos");
    // O que está na linha não se repete no painel.
    expect(painel.textContent).not.toContain("Dona");
  });

  it("\"Só atrasados\" liga o mesmo filtro de antes (`overdueOnly`)", async () => {
    const { onChange } = montar();
    await userEvent.click(screen.getByRole("button", { name: "Filtros" }));
    await userEvent.click(screen.getByRole("button", { name: "Só atrasados" }));

    expect(onChange).toHaveBeenCalledWith(expect.objectContaining({ overdueOnly: true }));
  });

  it("o botão \"Filtros\" conta os filtros ligados e o painel oferece limpar", async () => {
    const { onChange } = montar({ status: "won", overdueOnly: true });

    await userEvent.click(screen.getByRole("button", { name: "Filtros (2)" }));
    await userEvent.click(screen.getByRole("button", { name: "Limpar filtros" }));

    expect(onChange).toHaveBeenCalledWith({ status: "all" });
  });
});
