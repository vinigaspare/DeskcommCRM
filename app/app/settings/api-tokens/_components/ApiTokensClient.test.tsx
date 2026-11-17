/**
 * A tela de tokens de API no desenho da base E: ativos primeiro, revogados
 * recolhidos, botão principal no cabeçalho da casca e a fileira de links para
 * a tela irmã.
 *
 * O que se mede é a ARRUMAÇÃO. Quem emite e revoga continua sendo a API, com
 * teste próprio (`tests/api/emitir-token-respeita-o-teto-da-organizacao.test.ts`).
 * Os valores abaixo são de mentira: nenhum token real passa por aqui.
 */
import { fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { ApiTokenRow } from "@/hooks/team/useApiTokens";

const estado: { data?: { data: ApiTokenRow[] }; isLoading: boolean; isError: boolean } = {
  data: { data: [] },
  isLoading: false,
  isError: false,
};
const refetch = vi.fn();

vi.mock("@/hooks/team/useApiTokens", () => ({
  useApiTokens: () => ({ ...estado, refetch }),
  useCreateApiToken: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useRevokeApiToken: () => ({ mutateAsync: vi.fn(), isPending: false }),
}));
vi.mock("@/hooks/i18n/useT", () => ({ useT: () => (texto: string) => texto }));
vi.mock("@/hooks/i18n/useLocaleDeData", () => ({ useTagDeIdioma: () => "pt-BR" }));

import { FileiraDeTelas } from "@/components/recursos-opcionais/FileiraDeTelas";

import { ApiTokensClient } from "./ApiTokensClient";

function token(parte: Partial<ApiTokenRow>): ApiTokenRow {
  return {
    id: "id-falso",
    name: "Token de teste",
    prefix: "dsk_falso",
    scopes: ["contacts:read"],
    last_used_at: null,
    expires_at: null,
    revoked_at: null,
    created_at: "2026-01-01T00:00:00.000Z",
    ...parte,
  };
}

let lugarNoCabecalho: HTMLElement;
beforeEach(() => {
  lugarNoCabecalho = document.createElement("div");
  lugarNoCabecalho.setAttribute("data-cabecalho-direita", "");
  document.body.appendChild(lugarNoCabecalho);
  estado.data = { data: [] };
  estado.isLoading = false;
  estado.isError = false;
  refetch.mockReset();
});
afterEach(() => lugarNoCabecalho.remove());

describe("tokens de API: ativos primeiro, revogados recolhidos", () => {
  it("separa os ativos dos revogados e conta os revogados no resumo", () => {
    estado.data = {
      data: [
        token({ id: "a", name: "Planilha de teste" }),
        token({ id: "b", name: "Antigo um", revoked_at: "2026-02-01T00:00:00.000Z" }),
        token({ id: "c", name: "Antigo dois", revoked_at: "2026-02-02T00:00:00.000Z" }),
      ],
    };
    const { container } = render(<ApiTokensClient />);

    const ativos = container.querySelector('[data-tokens="ativos"]') as HTMLElement;
    expect(within(ativos).getByText("Planilha de teste")).toBeTruthy();
    expect(within(ativos).queryByText("Antigo um")).toBeNull();
    // Só o token ativo tem o que revogar.
    expect(screen.getAllByRole("button", { name: /^Revogar/ })).toHaveLength(1);

    const revogados = container.querySelector('[data-tokens="revogados"]') as HTMLDetailsElement;
    expect(revogados.open).toBe(false);
    expect(within(revogados).getByText("2 tokens revogados")).toBeTruthy();
  });

  it("mostra o prefixo e a validade, e nunca um campo de segredo", () => {
    estado.data = { data: [token({ id: "a", expires_at: "2027-02-12T12:00:00.000Z" })] };
    const { container } = render(<ApiTokensClient />);
    expect(screen.getByText("dsk_falso…")).toBeTruthy();
    expect(screen.getByText(/^Vence /)).toBeTruthy();
    expect(container.textContent).not.toContain("plaintext");
  });

  it("vazio: explica e oferece criar; o botão principal mora no cabeçalho da casca", () => {
    render(<ApiTokensClient />);
    expect(screen.getByText("Nenhum token criado ainda.")).toBeTruthy();
    expect(within(lugarNoCabecalho).getByRole("button", { name: "Criar token" })).toBeTruthy();
    // Abrir o formulário não cria nada: só mostra os campos.
    fireEvent.click(within(lugarNoCabecalho).getByRole("button", { name: "Criar token" }));
    expect(screen.getByText("Criar novo token")).toBeTruthy();
  });

  it("erro de leitura não se disfarça de lista vazia e oferece tentar de novo", () => {
    estado.data = undefined;
    estado.isError = true;
    render(<ApiTokensClient />);
    expect(screen.queryByText("Nenhum token criado ainda.")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Tentar de novo" }));
    expect(refetch).toHaveBeenCalledTimes(1);
  });
});

describe("fileira de links entre telas irmãs", () => {
  it("marca a tela aberta e some quando só há uma tela para mostrar", () => {
    const { rerender, container } = render(
      <FileiraDeTelas
        rotulo="API e assistente externo"
        telas={[
          { href: "/app/settings/api-tokens", rotulo: "API", atual: true },
          { href: "/app/settings/assistente-externo", rotulo: "Assistente externo", atual: false },
        ]}
      />,
    );
    expect(screen.getByRole("link", { name: "API" }).getAttribute("aria-current")).toBe("page");
    expect(
      screen.getByRole("link", { name: "Assistente externo" }).getAttribute("aria-current"),
    ).toBeNull();

    rerender(
      <FileiraDeTelas
        rotulo="API e assistente externo"
        telas={[
          { href: "/app/settings/assistente-externo", rotulo: "Assistente externo", atual: true },
        ]}
      />,
    );
    expect(container.querySelector("[data-fileira-de-telas]")).toBeNull();
  });
});
