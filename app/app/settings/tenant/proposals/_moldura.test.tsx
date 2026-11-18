import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { MolduraDePropostas } from "./_moldura";

vi.mock("@/hooks/i18n/useT", () => ({ useT: () => (chave: string) => chave }));

// A fileira "Propostas | Modelos" saiu na revisão visual de 18/11/2026: a casca
// de Ajustes mostra a seção e a trilha, e o desenho não tem segundo seletor.
describe("MolduraDePropostas", () => {
  it("dá o nome da tela ao leitor de tela, sem segundo seletor", () => {
    render(
      <MolduraDePropostas atual="modelos">
        <p>conteúdo</p>
      </MolduraDePropostas>,
    );
    // O título visível é da casca: aqui o nome da tela fica só para leitor de tela.
    expect(screen.getByRole("heading", { name: "Modelos de proposta" })).toHaveClass("sr-only");
    expect(screen.queryByRole("navigation")).toBeNull();
    expect(screen.getByText("conteúdo")).toBeVisible();
  });
});
