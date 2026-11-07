/**
 * O logo da marca volta à casca (pendência do Bloco 2 do pós-virada).
 *
 * Desde a virada o trilho novo só mostrava as iniciais da empresa: o logo que a
 * empresa ou a instalação sobe pela tela de Marca aparecia nas telas públicas e
 * em nenhum lugar do app. A barra antiga era o único lugar dele.
 */
import { cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { MarcaNoTrilho } from "@/components/nautilus/MenuNovo";
import { resolveBranding } from "@/lib/branding";
import { MarcaDaInstalacaoProvider } from "@/lib/branding/contexto";

const auth = vi.hoisted(() => ({ activeOrg: null as unknown }));
vi.mock("@/hooks/auth/AuthProvider", () => ({ useAuth: () => auth }));

afterEach(cleanup);

const CLARO = "https://example.test/claro.png";
const ESCURO = "https://example.test/escuro.png";
const INSTALACAO = "https://example.test/instalacao.png";

function trilho(org: unknown, logoDaInstalacao: string | null = null, escuroDaInstalacao: string | null = null) {
  auth.activeOrg = org;
  const marca = { ...resolveBranding("Nautilus CRM", logoDaInstalacao), logoDarkUrl: escuroDaInstalacao };
  return render(
    <MarcaDaInstalacaoProvider marca={marca}>
      <MarcaNoTrilho />
    </MarcaDaInstalacaoProvider>,
  );
}

const imagens = (c: HTMLElement) => [...c.querySelectorAll("img")].map((i) => i.getAttribute("src"));

describe("logo da marca no trilho", () => {
  it("sem logo nenhum, as iniciais da empresa", () => {
    const { container } = trilho({ id: "o1", name: "Clínica Alfa" });
    expect(imagens(container)).toEqual([]);
    expect(container.textContent).toBe("CA");
  });

  it("as iniciais seguem o nome que a empresa deu à marca", () => {
    const { container } = trilho({ id: "o1", name: "Empresa Alfa", marca: { nome: "Alfa Atendimento" } });
    expect(container.textContent).toBe("AA");
  });

  it("o logo da empresa vence o da instalação", () => {
    const { container } = trilho({ id: "o1", name: "Alfa", marca: { logoUrl: CLARO } }, INSTALACAO);
    expect(imagens(container)).toEqual([CLARO]);
    expect(container.querySelector("img")?.getAttribute("alt")).toBe("Alfa");
  });

  it("sem logo da empresa, vale o da instalação", () => {
    const { container } = trilho({ id: "o1", name: "Alfa" }, INSTALACAO, ESCURO);
    expect(imagens(container)).toEqual([INSTALACAO, ESCURO]);
  });

  it("logo próprio da empresa não herda a arte escura da instalação", () => {
    const { container } = trilho({ id: "o1", name: "Alfa", marca: { logoUrl: CLARO } }, INSTALACAO, ESCURO);
    expect(imagens(container)).toEqual([CLARO]);
    // sem arte do escuro, o fundo claro protege o contraste
    expect(container.querySelector("[data-marca-no-trilho]")?.className).toContain("dark:bg-white");
    // a mesma sombra da moldura na tela de entrada, que a spec do logo mede no navegador
    expect(container.querySelector("[data-marca-no-trilho]")?.className).toContain("dark:shadow-sm");
  });

  it("com arte do escuro, cada tema mostra a sua", () => {
    const { container } = trilho({ id: "o1", name: "Alfa", marca: { logoUrl: CLARO, logoDarkUrl: ESCURO } });
    const [claro, escuro] = [...container.querySelectorAll("img")];
    expect(claro?.className).toContain("dark:hidden");
    expect(escuro?.className).toContain("hidden dark:block");
    expect(container.querySelector("[data-marca-no-trilho]")?.className).not.toContain("dark:bg-white");
  });
});
