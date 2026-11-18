/**
 * NAUTILUS, base E: o tema fica fixo no claro.
 *
 * Decisão do Vinicius em 16/11/2026: só o claro foi desenhado e aprovado, e o
 * botão de tema sai da interface até o escuro ser desenhado e aprovado.
 *
 * Tirar o botão não bastava, e é isso que este arquivo mede: quem já tinha o
 * escuro salvo no navegador, ou usa o sistema no escuro, continuaria no escuro.
 */
import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { ThemeToggle } from "@/components/theme/theme-toggle";
import { CHAVE_DO_TEMA, TEMA_FIXO, scriptDeTema } from "@/lib/tema-fixo";
import { ThemeProvider, useTheme } from "@/lib/theme";

// O sistema no ESCURO: é o pior caso para um tema fixo no claro.
window.matchMedia = vi.fn().mockImplementation((query: string) => ({
  matches: query.includes("dark"),
  media: query,
  addEventListener: vi.fn(),
  removeEventListener: vi.fn(),
})) as unknown as typeof window.matchMedia;

afterEach(() => {
  cleanup();
  window.localStorage.clear();
  document.documentElement.removeAttribute("data-theme");
});

function Resolvido() {
  return <output>{useTheme().resolvedTheme}</output>;
}

describe("tema fixo no claro", () => {
  it("o tema fixo é o claro", () => {
    expect(TEMA_FIXO).toBe("light");
  });

  it("o escuro salvo no navegador e o sistema no escuro não pintam a tela de escuro", () => {
    window.localStorage.setItem(CHAVE_DO_TEMA, "dark");
    act(() => {
      render(
        <ThemeProvider>
          <Resolvido />
        </ThemeProvider>,
      );
    });
    expect(screen.getByRole("status")).toHaveTextContent("light");
    expect(document.documentElement.getAttribute("data-theme")).toBe("light");
  });

  it("o botão de tema não desenha nada", () => {
    const { container } = render(
      <ThemeProvider>
        <ThemeToggle />
      </ThemeProvider>,
    );
    expect(container).toBeEmptyDOMElement();
  });

  it("o script do <head> escreve o claro sem ler o navegador", () => {
    const script = scriptDeTema();
    expect(script).toContain("'data-theme','light'");
    expect(script).not.toContain("localStorage");
    expect(script).not.toContain("matchMedia");
    // Roda de verdade: com o escuro salvo, o atributo sai claro.
    window.localStorage.setItem(CHAVE_DO_TEMA, "dark");
    new Function(script)();
    expect(document.documentElement.getAttribute("data-theme")).toBe("light");
  });

  it("GUARDA DE VACUIDADE: com o tema solto, o script volta a ler a preferência salva", () => {
    window.localStorage.setItem(CHAVE_DO_TEMA, "dark");
    new Function(scriptDeTema(null))();
    expect(document.documentElement.getAttribute("data-theme")).toBe("dark");
  });

  it("o layout raiz usa o script deste módulo", async () => {
    const { readFileSync } = await import("node:fs");
    const layout = readFileSync("app/layout.tsx", "utf8");
    expect(layout).toContain("const THEME_INIT_SCRIPT = scriptDeTema();");
  });
});
