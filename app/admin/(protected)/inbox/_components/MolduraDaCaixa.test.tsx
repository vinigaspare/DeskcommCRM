/**
 * A moldura da caixa do painel mostra um cartão por vez no celular: a lista sem
 * conversa aberta, a conversa quando a URL traz uma. O título da tela é um só.
 */
import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

const { useParams } = vi.hoisted(() => ({ useParams: vi.fn() }));
vi.mock("next/navigation", () => ({ useParams }));

import { MolduraDaCaixa } from "./MolduraDaCaixa";

function desenhar() {
  render(
    <MolduraDaCaixa lista={<p>lista de conversas</p>}>
      <p>conversa aberta</p>
    </MolduraDaCaixa>,
  );
  return {
    lista: screen.getByText("lista de conversas").parentElement as HTMLElement,
    conversa: screen.getByText("conversa aberta").parentElement as HTMLElement,
  };
}

describe("MolduraDaCaixa", () => {
  it("sem conversa na URL, o celular vê a lista e esconde a conversa", () => {
    useParams.mockReturnValue({});
    const { lista, conversa } = desenhar();
    expect(lista.className).not.toContain("max-lg:hidden");
    expect(conversa.className).toContain("max-lg:hidden");
    expect(screen.getAllByRole("heading", { level: 1 })).toHaveLength(1);
  });

  it("com conversa na URL, o celular vê a conversa e esconde a lista", () => {
    useParams.mockReturnValue({ conversationId: "c-1" });
    const { lista, conversa } = desenhar();
    expect(lista.className).toContain("max-lg:hidden");
    expect(conversa.className).not.toContain("max-lg:hidden");
  });
});
