/**
 * Nautilus (Etapa 13): o menu do admin em três seções, sem perder item.
 */
import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({ usePathname: () => "/admin/tenants" }));
vi.mock("@/lib/branding/contexto", () => ({ useMarcaDaInstalacao: () => ({ name: "Nautilus", logoUrl: null }) }));

import { IdiomaProvider } from "@/lib/i18n/IdiomaProvider";
import { ProvedorDaInterfaceNova } from "@/lib/nautilus/contexto-da-interface-nova";

import { AdminSidebar, secaoDoItemDoAdmin } from "./AdminSidebar";

describe("menu do admin em seções", () => {
  it("mostra as três seções na ordem, com o item ativo marcado", () => {
    const { container } = render(<AdminSidebar userEmail="dono@exemplo.test" />);
    const secoes = [...container.querySelectorAll("[data-secao-do-admin]")].map((e) => e.getAttribute("data-secao-do-admin"));
    expect(secoes).toEqual(["Operação", "Pessoas e acesso", "Instalação"]);
    expect(screen.getByRole("link", { name: "Tenants" }).getAttribute("aria-current")).toBe("page");
  });

  it("item sem seção cai em Instalação", () => {
    expect(secaoDoItemDoAdmin("/admin/tela-nova")).toBe("Instalação");
    expect(secaoDoItemDoAdmin("/admin/users")).toBe("Pessoas e acesso");
  });

  it("com o vocabulário novo (Etapa 14), os rótulos saem em português", () => {
    render(
      <IdiomaProvider locale="pt-BR">
        <ProvedorDaInterfaceNova ligada>
          <AdminSidebar userEmail="dono@exemplo.test" />
        </ProvedorDaInterfaceNova>
      </IdiomaProvider>,
    );
    for (const nome of ["Painel", "Empresas", "Auditoria", "Incidentes", "Uso", "Usuários", "Administradores"]) {
      expect(screen.getByRole("link", { name: nome }), nome).toBeTruthy();
    }
    expect(screen.queryByRole("link", { name: "Tenants" })).toBeNull();
  });
});
