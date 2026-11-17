/**
 * Chaves e Modelos são telas irmãs: a fileira leva de uma à outra e marca a
 * tela aberta para leitor de tela.
 */
import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { FileiraDeChavesEModelos } from "./_moldura";

afterEach(cleanup);

describe("FileiraDeChavesEModelos", () => {
  it("em Chaves, marca Chaves e leva a Modelos", () => {
    render(<FileiraDeChavesEModelos atual="chaves" />);
    const fileira = screen.getByRole("navigation", { name: "Chaves e modelos" });
    const chaves = within(fileira).getByRole("link", { name: "Chaves" });
    const modelos = within(fileira).getByRole("link", { name: "Modelos" });
    expect(chaves).toHaveAttribute("aria-current", "page");
    expect(modelos).not.toHaveAttribute("aria-current");
    expect(modelos).toHaveAttribute("href", "/app/ai/providers");
  });

  it("em Modelos, marca Modelos e leva a Chaves", () => {
    render(<FileiraDeChavesEModelos atual="modelos" />);
    expect(screen.getByRole("link", { name: "Modelos" })).toHaveAttribute("aria-current", "page");
    expect(screen.getByRole("link", { name: "Chaves" })).toHaveAttribute(
      "href",
      "/app/ai/credentials",
    );
  });
});
