/**
 * Passo 1.3 do pós-virada: as 33 telas de Configurações carregam sem pulo.
 *
 * Cada pasta de `app/app/settings` com `page.tsx` tem um `loading.tsx` que usa
 * o molde único (`EsqueletoDeAjuste`) com a forma registrada em
 * `lib/nautilus/esqueletos-de-ajuste.ts`, e a auditoria da interface nova
 * percorre todas elas. Tela nova sem esqueleto, sem forma ou fora da auditoria
 * reprova aqui. Carregamento por frase solta ("Carregando…") também: dentro da
 * tela ele empurrava o conteúdo quando os dados chegavam.
 */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { EsqueletoDaTelaDeAjuste, EsqueletoDeAjuste } from "@/components/nautilus/EsqueletoDeAjuste";
import { FORMA_DO_AJUSTE, formaDaRota } from "@/lib/nautilus/esqueletos-de-ajuste";

const navegacao = vi.hoisted(() => ({ endereco: "/app/settings" }));
vi.mock("@/hooks/i18n/useT", () => ({ useT: () => (chave: string) => chave }));
vi.mock("next/navigation", () => ({ usePathname: () => navegacao.endereco }));
afterEach(cleanup);

const RAIZ = join(process.cwd(), "app/app/settings");

const pastas = (readdirSync(RAIZ, { recursive: true, encoding: "utf8" }) as string[])
  .filter((f) => f === "page.tsx" || f.endsWith("/page.tsx"))
  .map((f) => (f === "page.tsx" ? "" : f.slice(0, -"/page.tsx".length)));

const rotaDa = (pasta: string) => (pasta ? `/app/settings/${pasta}` : "/app/settings");

describe("toda tela de Configurações tem esqueleto do molde único", () => {
  // 35 desde o Nautilus 6.7: Configuração guiada e Assistente externo (MCP).
  it("são 35 telas", () => {
    expect(pastas).toHaveLength(35);
  });

  it.each(pastas)("app/app/settings/%s", (pasta) => {
    const rota = rotaDa(pasta);
    const loading = readFileSync(join(RAIZ, pasta, "loading.tsx"), "utf8");
    expect(loading).toContain(`<EsqueletoDaTelaDeAjuste rota="${rota}" />`);
    expect(FORMA_DO_AJUSTE[rota]?.length ?? 0).toBeGreaterThan(0);
  });

  it("a forma vem do endereço de destino, inclusive na rota com segmento dinâmico", () => {
    expect(formaDaRota("/app/settings/marca")).toBe(FORMA_DO_AJUSTE["/app/settings/marca"]);
    expect(formaDaRota("/app/settings/tenant/agenda/")).toBe(FORMA_DO_AJUSTE["/app/settings/tenant/agenda"]);
    expect(formaDaRota("/app/settings/tenant/proposals/modelos/novo?x=1")).toBe(
      FORMA_DO_AJUSTE["/app/settings/tenant/proposals/modelos/[slug]"],
    );
    expect(formaDaRota("/app/inbox")).toBeNull();
  });

  it("o carregamento do índice, aparecendo numa navegação para a Marca, desenha a Marca", () => {
    navegacao.endereco = "/app/settings/marca";
    const { container } = render(<EsqueletoDaTelaDeAjuste rota="/app/settings" />);
    // Marca: um formulário de cinco campos (cinco caixas + rótulos), e não os nove cartões do índice.
    expect(container.querySelectorAll(".h-10").length).toBe(5);
    expect(container.querySelectorAll(".h-28").length).toBe(0);
  });

  it("o mapa de formas não tem rota que não existe", () => {
    expect(Object.keys(FORMA_DO_AJUSTE).sort()).toEqual(pastas.map(rotaDa).sort());
  });

  it("nenhuma tela de Configurações carrega com frase solta", () => {
    const soltas = (readdirSync(RAIZ, { recursive: true, encoding: "utf8" }) as string[])
      .filter((f) => /\.tsx$/.test(f) && !f.includes(".test."))
      .filter((f) => /t\("Carregando(…|\.\.\.)"\)/.test(readFileSync(join(RAIZ, f), "utf8")));
    expect(soltas).toEqual([]);
  });
});

describe("a auditoria da interface nova percorre as 33", () => {
  it("cada tela está na lista AJUSTES do script", () => {
    const script = readFileSync(join(process.cwd(), "scripts/nautilus/auditar-interface-nova.mjs"), "utf8");
    const lista = script.slice(script.indexOf("export const AJUSTES"));
    for (const pasta of pastas) {
      const caminho = rotaDa(pasta).replace("[slug]", "novo");
      expect(lista, caminho).toContain(`"${caminho}"]`);
    }
  });
});

describe("o molde", () => {
  it("avisa o leitor de tela e esconde os blocos dele", () => {
    const { container } = render(
      <EsqueletoDeAjuste blocos={[{ tipo: "formulario", campos: 2 }, { tipo: "lista", linhas: 3 }]} />,
    );
    const status = screen.getByRole("status");
    expect(status.getAttribute("aria-busy")).toBe("true");
    expect(status.textContent).toContain("Carregando…");
    expect(container.querySelectorAll("[data-esqueleto]").length).toBeGreaterThan(0);
    for (const bloco of container.querySelectorAll("[data-esqueleto-de-ajuste] > div")) {
      expect(bloco.getAttribute("aria-hidden")).toBe("true");
    }
  });

  it("sem cabeçalho, só os blocos", () => {
    const { container } = render(<EsqueletoDeAjuste semCabecalho blocos={[{ tipo: "lista", linhas: 2 }]} />);
    expect(container.querySelectorAll("[data-esqueleto]")).toHaveLength(2);
  });
});
