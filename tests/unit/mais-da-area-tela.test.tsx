/**
 * O "Mais" de Clientes, IA e Resultados como no desenho aprovado (revisão
 * visual de 18/11/2026, lote 3): busca no topo que filtra as telas do próprio
 * "Mais", quadrado de ícone na cor da tela e o título curto da seção.
 *
 * A regra da cor e do título é de `lib/nautilus/mais-da-area.test.ts`; aqui é o
 * desenho que o `NavHub` entrega com `mais`.
 */
import { afterEach, describe, expect, it } from "vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";

import { NavHub } from "@/components/shell/NavHub";

afterEach(cleanup);

const clientes = (locale?: "es") =>
  render(
    <NavHub
      group="crm"
      isPlatformAdmin={false}
      role="admin"
      title="CRM"
      subtitle=""
      modulosLigados={[]}
      capacidadesLigadas={[]}
      semTitulo
      mais={{ area: "Clientes" }}
      locale={locale}
    />,
  );

describe("o Mais da área", () => {
  it("abre com a busca 'Procurar em Clientes' e as seções com o nome curto", () => {
    clientes();
    expect(screen.getByRole("searchbox", { name: "Procurar em Clientes" })).toBeInTheDocument();
    const secoes = screen.getAllByRole("heading", { level: 2 }).map((h) => h.textContent?.trim());
    expect(secoes[0]).toBe("Dia a dia da venda");
    expect(secoes).not.toContain("O dia a dia da venda");
  });

  it("cada tela leva o quadrado na cor dela", () => {
    clientes();
    const quadrado = (nome: RegExp) =>
      screen.getByRole("link", { name: nome }).querySelector("span[aria-hidden]")?.className ?? "";
    expect(quadrado(/Prospecção/)).toContain("bg-accent-soft");
    expect(quadrado(/Campanhas de ligação/)).toContain("bg-success-bg");
    expect(quadrado(/Planos de tarefa/)).toContain("bg-warning-bg");
  });

  it("a busca filtra as telas do próprio Mais, sem acento, e some com a seção vazia", () => {
    clientes();
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "prospeccao" } });
    expect(screen.getByRole("link", { name: /Prospecção/ })).toHaveAttribute("href", "/app/prospecting");
    expect(screen.queryByRole("link", { name: /Produtos/ })).toBeNull();
    expect(screen.getAllByRole("heading", { level: 2 }).map((h) => h.textContent?.trim())).toEqual([
      "Dia a dia da venda",
    ]);

    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "xyz nada" } });
    expect(screen.getByRole("status")).toHaveTextContent("Nenhuma tela com esse nome.");
  });

  it("a busca também acha pela frase que explica a tela", () => {
    clientes();
    const secao = screen.getByRole("region", { name: "Preparar a venda" });
    expect(within(secao).getByRole("link", { name: /Produtos/ })).toBeTruthy();
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "catálogo" } });
    expect(screen.getByRole("link", { name: /Produtos/ })).toBeTruthy();
  });

  it("no cartão de Clientes o nome da tela é o título dele, que as jornadas procuram", () => {
    clientes();
    expect(screen.getByRole("heading", { level: 3, name: "Prospecção", exact: true })).toBeInTheDocument();
  });

  it("fala espanhol quando a página entrega o idioma", () => {
    clientes("es");
    expect(screen.getByRole("searchbox", { name: "Buscar en Clientes" })).toBeInTheDocument();
    expect(screen.getAllByRole("heading", { level: 2 })[0]).toHaveTextContent("Día a día de la venta");
  });
});
