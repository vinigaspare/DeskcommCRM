/**
 * A fileira de Conhecimento leva às três telas que moram na mesma aba e marca
 * a que está aberta. Revisão e Memória não têm aba própria na casca: sem estes
 * links, só se chega a elas digitando o endereço.
 */
import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { FileiraDoConhecimento } from "./_fileira";

vi.mock("next/link", () => ({
  default: ({ href, children, ...resto }: { href: string; children: unknown }) => (
    <a href={typeof href === "string" ? href : ""} {...(resto as object)}>
      {children as never}
    </a>
  ),
}));

describe("fileira de Conhecimento", () => {
  it("tem os três destinos e marca só a tela aberta", () => {
    render(<FileiraDoConhecimento atual="revisao" t={(texto) => texto} />);

    const links = screen.getAllByRole("link");
    expect(links.map((l) => [l.textContent, l.getAttribute("href")])).toEqual([
      ["Materiais", "/app/ai/knowledge/sources"],
      ["Revisão", "/app/ai/knowledge/revisao"],
      ["Memória", "/app/ai/memory"],
    ]);
    expect(
      links.filter((l) => l.getAttribute("aria-current") === "page").map((l) => l.textContent),
    ).toEqual(["Revisão"]);
  });
});
