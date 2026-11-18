// @vitest-environment jsdom
/**
 * Faturamento e Honorários no desenho base E: o que é novo na tela.
 *
 *   1. O extrato separa os lançamentos por dia, na ordem em que a rota devolve,
 *      sem somar nada.
 *   2. O filtro Todos, Entradas e Saídas só esconde linha: não muda número.
 *   3. A fileira entre as duas telas só mostra Honorários onde o módulo está
 *      instalado. Sem ele sobra uma tela só, e a fileira não desenha nada.
 */
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";

import { FileiraDoFaturamento } from "@/app/app/faturamento/_fileira";
import {
  agruparPorDia,
  ListaDeLancamentos,
  type Lancamento,
} from "@/app/app/faturamento/_lancamentos";

afterEach(cleanup);

function lancamento(id: string, dia: string, direction: "in" | "out"): Lancamento {
  return {
    id,
    direction,
    amount_cents: 1000,
    currency: "BRL",
    description: `Linha ${id}`,
    entry_date: dia,
    status: "paid",
    origin: "manual",
  };
}

const LINHAS = [
  lancamento("a", "2026-11-14", "in"),
  lancamento("b", "2026-11-14", "out"),
  lancamento("c", "2026-11-13", "in"),
];

describe("extrato por dia", () => {
  it("põe junto o que é do mesmo dia e mantém a ordem da rota", () => {
    const dias = agruparPorDia(LINHAS);
    expect(dias.map(([dia, linhas]) => [dia, linhas.map((l) => l.id)])).toEqual([
      ["2026-11-14", ["a", "b"]],
      ["2026-11-13", ["c"]],
    ]);
  });

  it("o filtro de saídas esconde as entradas e deixa o dia sem linha de fora", async () => {
    render(
      <ListaDeLancamentos
        lancamentos={LINHAS}
        contas={[]}
        moeda="BRL"
        podeLancar={false}
        onCriar={vi.fn()}
        onPagar={vi.fn()}
        onRemover={vi.fn()}
      />,
    );
    expect(screen.getAllByRole("row")).toHaveLength(3);
    expect(screen.getAllByRole("heading", { level: 3 })).toHaveLength(2);

    await userEvent.setup().click(screen.getByRole("button", { name: "Saídas" }));

    expect(screen.getAllByRole("row")).toHaveLength(1);
    expect(screen.getByText("Linha b")).toBeInTheDocument();
    expect(screen.queryByText("Linha a")).toBeNull();
    expect(screen.getAllByRole("heading", { level: 3 })).toHaveLength(1);
  });
});

describe("fileira entre Faturamento e Honorários", () => {
  const t = (texto: string) => texto;

  it("sem o módulo de honorários não desenha nada", () => {
    const { container } = render(
      <FileiraDoFaturamento atual="faturamento" t={t} comHonorarios={false} />,
    );
    expect(container).toBeEmptyDOMElement();
  });

  it("com o módulo, mostra as duas telas e marca a atual", () => {
    render(<FileiraDoFaturamento atual="honorarios" t={t} comHonorarios />);
    const links = screen.getAllByRole("link");
    expect(links.map((l) => l.getAttribute("href"))).toEqual([
      "/app/faturamento",
      "/app/honorarios",
    ]);
    expect(screen.getByRole("link", { name: "Honorários" })).toHaveAttribute(
      "aria-current",
      "page",
    );
    expect(screen.getByRole("link", { name: "Faturamento" })).not.toHaveAttribute("aria-current");
  });
});
