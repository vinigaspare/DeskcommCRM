/**
 * A LISTA DE FLUXOS NO DESENHO DA BASE E.
 *
 * Criar e importar moram no cabeçalho da casca; "Começar de um modelo" aparece
 * uma vez só em cada estado (as specs e2e clicam nele sem desempate); e a linha
 * do fluxo continua sendo um `li`, que é como as specs a encontram.
 */
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { FollowupFlowPointerRow } from "@/hooks/followup/useFollowupFlows";
import { MODELOS_DE_FOLLOWUP } from "@/lib/followup/modelos";

const h = vi.hoisted(() => ({
  lista: [] as unknown[],
  mutacao: () => ({ mutate: vi.fn(), mutateAsync: vi.fn(), isPending: false }),
}));
vi.mock("@/hooks/followup/useFollowupFlows", () => ({
  useFollowupFlows: () => ({ data: h.lista }),
  useImportFollowupFlow: h.mutacao,
  useCreateFollowupFlow: h.mutacao,
  useDuplicateFollowupFlow: h.mutacao,
  useExportFollowupFlow: h.mutacao,
}));
vi.mock("@/hooks/followup/useFollowupFlow", () => ({
  useDeleteFollowupFlow: h.mutacao,
  useRenameFollowupFlow: h.mutacao,
}));
vi.mock("@/hooks/followup/useInstalarModelo", () => ({ useInstalarModelo: h.mutacao }));
vi.mock("@/hooks/followup/useEtapasDeGatilho", () => ({
  useEtapasDeGatilho: () => ({ etapas: [], carregando: false }),
}));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn(), replace: vi.fn() }),
}));

import { FlowsList } from "./FlowsList";

const FLUXO = {
  id: "11111111-1111-4111-8111-111111111111",
  name: MODELOS_DE_FOLLOWUP[0]!.nome,
  status: "draft",
  active_version_id: null,
  handoff_policy: "pause",
  updated_at: "2026-10-19T12:00:00Z",
} as FollowupFlowPointerRow;

function tela(canWrite: boolean) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return (
    <QueryClientProvider client={client}>
      <FlowsList initialData={[]} canWrite={canWrite} />
    </QueryClientProvider>
  );
}

describe("lista de fluxos", () => {
  beforeEach(() => {
    // O lugar que a casca oferece para o botão principal da tela.
    const lugar = document.createElement("div");
    lugar.setAttribute("data-cabecalho-direita", "");
    document.body.appendChild(lugar);
  });
  afterEach(() => {
    cleanup();
    document.querySelectorAll("[data-cabecalho-direita]").forEach((el) => el.remove());
    h.lista = [];
  });

  it("vazia: criar e importar no cabeçalho, e o modelo como a ação do vazio", () => {
    render(tela(true));
    const cabecalho = document.querySelector("[data-cabecalho-direita]")!;
    // O desenho chama o botão de "Novo follow-up" (revisão visual, lote 2).
    expect(cabecalho.querySelector('[aria-label="Novo follow-up"]')).toBeTruthy();
    expect(cabecalho.querySelector('[data-testid="import-followup-flow"]')).toBeTruthy();
    expect(screen.getAllByRole("button", { name: "Novo follow-up" })).toHaveLength(1);
    expect(screen.getAllByRole("button", { name: /Começar de um modelo/ })).toHaveLength(1);
  });

  it("com fluxo: uma linha `li`, os atalhos de modelo e o modelo já instalado marcado", () => {
    h.lista = [FLUXO];
    const { container } = render(tela(true));
    const linhas = [...container.querySelectorAll("li")].filter((li) =>
      li.textContent?.includes(FLUXO.name),
    );
    expect(linhas).toHaveLength(1);
    expect(screen.getAllByRole("button", { name: /Começar de um modelo/ })).toHaveLength(1);
    const atalho = screen.getByTestId(`atalho-do-modelo-${MODELOS_DE_FOLLOWUP[0]!.id}`);
    expect(atalho.textContent).toContain("Já instalado");
    expect(container.querySelector("h1")).toBeNull();
  });

  it("sem permissão de escrita: nada de criar, importar ou modelo", () => {
    h.lista = [FLUXO];
    render(tela(false));
    expect(document.querySelector("[data-cabecalho-direita]")!.children).toHaveLength(0);
    expect(screen.queryByRole("button", { name: /Começar de um modelo/ })).toBeNull();
    expect(screen.queryByTestId("rename-followup-flow")).toBeNull();
  });
});
