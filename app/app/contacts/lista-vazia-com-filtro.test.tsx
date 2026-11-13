/**
 * Lista de Contatos vazia: a causa tem de aparecer na tela.
 *
 * Com o filtro "Pessoais" ligado e nenhum contato pessoal, a tela dizia
 * "Nenhum contato ainda", a mesma frase da empresa sem contato nenhum. Quem
 * opera lia que a base tinha sumido. Com filtro aplicado e lista vazia, a tela
 * diz que nada bateu com o filtro e oferece limpar; sem filtro, segue a frase
 * de empresa vazia.
 */
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { ContactsListClient } from "@/app/app/contacts/_client";

const filtrosPedidos: Array<Record<string, unknown>> = [];

vi.mock("@/hooks/auth/AuthProvider", () => ({
  useActiveOrg: () => ({ orgId: "fb710000-0000-4000-8000-000000000001", role: "manager", cliente_pela_agenda: false }),
  usePermission: () => true,
}));
vi.mock("@/hooks/i18n/useT", () => ({ useT: () => (s: string) => s }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }) }));
vi.mock("@/components/channels/SeletorDeCanalParaConversa", () => ({
  useConversaNovaComEscolhaDeCanal: () => ({ iniciarConversa: vi.fn(), abrindo: false, seletor: null }),
}));
vi.mock("@/components/contacts/EditContactDialog", () => ({ EditContactDialog: () => null }));
vi.mock("@/components/contacts/NewContactDialog", () => ({ NewContactDialog: () => null }));
vi.mock("@/components/contacts/ImportContactsDialog", () => ({ ImportContactsDialog: () => null }));
vi.mock("@/components/contacts/MergeDialog", () => ({ MergeDialog: () => null }));
vi.mock("@/hooks/contacts/useContactList", () => ({
  useContactList: (filtros: Record<string, unknown>) => {
    filtrosPedidos.push(filtros);
    return { isLoading: false, isError: false, data: { pages: [{ data: [] }] }, hasNextPage: false };
  },
}));

function renderLista() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={qc}>
      <ContactsListClient />
    </QueryClientProvider>,
  );
}

const ultimoFiltro = () => filtrosPedidos[filtrosPedidos.length - 1] ?? {};

beforeEach(() => {
  filtrosPedidos.length = 0;
});

describe("lista de contatos vazia", () => {
  it("sem filtro, é a empresa sem contato: a frase de sempre, sem 'limpar'", () => {
    renderLista();
    expect(screen.getByText("Nenhum contato ainda")).toBeInTheDocument();
    expect(screen.queryByText("Nenhum contato bate com os filtros")).toBeNull();
    expect(screen.queryByRole("button", { name: "Limpar filtros" })).toBeNull();
  });

  it("Pessoais ligado e nenhum pessoal: diz que nada bateu e não que a empresa está vazia", async () => {
    const user = userEvent.setup();
    renderLista();
    await user.click(screen.getByTestId("filtro-pessoais"));

    expect(ultimoFiltro().pessoais).toBe(true);
    expect(screen.getByText("Nenhum contato bate com os filtros")).toBeInTheDocument();
    expect(screen.queryByText("Nenhum contato ainda")).toBeNull();
  });

  it("o 'Limpar filtros' do aviso desliga o filtro e a lista volta a ser a da empresa", async () => {
    const user = userEvent.setup();
    renderLista();
    await user.click(screen.getByTestId("filtro-pessoais"));

    // Dois botões: o da barra de filtros e o do aviso. O do aviso é o segundo.
    const limpar = screen.getAllByRole("button", { name: "Limpar filtros" });
    expect(limpar).toHaveLength(2);
    await user.click(limpar[1]!);

    expect(ultimoFiltro().pessoais).toBeUndefined();
    expect(screen.getByTestId("filtro-pessoais")).toHaveAttribute("aria-pressed", "false");
    expect(screen.getByText("Nenhum contato ainda")).toBeInTheDocument();
  });

  it("a busca vale como filtro: nada encontrado não é empresa vazia", async () => {
    const user = userEvent.setup();
    renderLista();
    await user.type(screen.getByPlaceholderText(/Buscar/), "Prado");

    expect(await screen.findByText("Nenhum contato bate com os filtros", {}, { timeout: 2000 })).toBeInTheDocument();
    expect(ultimoFiltro().search).toBe("Prado");
    expect(screen.queryByText("Nenhum contato ainda")).toBeNull();
  });
});
