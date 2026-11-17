import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { MolduraDePropostas } from "./_moldura";

vi.mock("@/hooks/i18n/useT", () => ({ useT: () => (chave: string) => chave }));

describe("MolduraDePropostas: a fileira de links do par", () => {
  it("marca a tela aberta e leva à irmã", () => {
    render(
      <MolduraDePropostas atual="modelos">
        <p>conteúdo</p>
      </MolduraDePropostas>,
    );
    const fileira = screen.getByRole("navigation", { name: "Telas de propostas" });
    expect(fileira).toBeVisible();
    expect(screen.getByRole("link", { name: "Modelos de proposta" })).toHaveAttribute(
      "aria-current",
      "page",
    );
    const irma = screen.getByRole("link", { name: "Propostas" });
    expect(irma).toHaveAttribute("href", "/app/settings/tenant/proposals");
    expect(irma).not.toHaveAttribute("aria-current");
    // O título visível é da casca: aqui o nome da tela fica só para leitor de tela.
    expect(screen.getByRole("heading", { name: "Modelos de proposta" })).toHaveClass("sr-only");
  });

  it("com as propostas desligadas não oferece os modelos, que a rota responde 404", () => {
    render(
      <MolduraDePropostas atual="propostas" mostrarModelos={false}>
        <p>conteúdo</p>
      </MolduraDePropostas>,
    );
    expect(screen.queryByRole("link", { name: "Modelos de proposta" })).toBeNull();
    expect(screen.getByRole("link", { name: "Propostas" })).toHaveAttribute("aria-current", "page");
  });
});
