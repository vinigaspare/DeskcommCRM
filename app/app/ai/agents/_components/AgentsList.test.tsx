/**
 * A lista de agentes no desenho novo (base E).
 *
 * O que se mede aqui é o que a tela promete a quem olha: o botão de criar mora
 * no cabeçalho da casca e só existe para quem pode criar; "Testar" só aparece
 * para o agente que tem versão publicada (é quando a aba de teste abre); a
 * busca filtra pelo nome; e a lista vazia diz o que fazer.
 */
import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import "@testing-library/jest-dom/vitest";

const lista = vi.hoisted(() => ({ data: [] as unknown[], isLoading: false }));

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn(), replace: vi.fn() }),
  usePathname: () => "/app/ai/agents",
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn(), message: vi.fn() } }));
vi.mock("@/app/app/ai/agents/_actions", () => ({
  pauseAgentAction: vi.fn(),
  unpauseAgentAction: vi.fn(),
  archiveAgentAction: vi.fn(),
  renameAgentAction: vi.fn(),
  duplicateAgentAction: vi.fn(),
}));
vi.mock("@/hooks/ai/useAgents", () => ({
  useAgentsList: () => lista,
}));

import { IdiomaProvider } from "@/lib/i18n/IdiomaProvider";
import type { AgentRow } from "@/hooks/ai/useAgent";
import { AgentsList } from "./AgentsList";

function agente(over: Partial<AgentRow>): AgentRow {
  return {
    id: "a1",
    organization_id: "org-1",
    name: "Recepção",
    description: null,
    model: "anthropic/claude-sonnet-4-6",
    system_prompt: "oi",
    is_active: true,
    is_default: false,
    kind: "mcp_agent",
    priority: 0,
    published_version_id: "v1",
    paused_at: null,
    archived_at: null,
    config: {},
    guardrails: {},
    active_kb_version_id: null,
    created_at: "2026-01-01T00:00:00Z",
    updated_at: "2026-01-01T00:00:00Z",
    ...over,
  } as unknown as AgentRow;
}

const PUBLICADO = agente({ id: "a1", name: "Recepção" });
const RASCUNHO = agente({ id: "a2", name: "Pós-venda", published_version_id: null });

function montar(agentes: AgentRow[], canWrite = true) {
  lista.data = agentes;
  lista.isLoading = false;
  return render(
    <IdiomaProvider locale="pt-BR">
      <AgentsList initialData={agentes} canWrite={canWrite} />
    </IdiomaProvider>,
  );
}

// O lugar que a casca oferece no cabeçalho: sem ele, `NoCabecalho` não desenha.
let lugarNoCabecalho: HTMLElement;
beforeEach(() => {
  lugarNoCabecalho = document.createElement("div");
  lugarNoCabecalho.setAttribute("data-cabecalho-direita", "");
  document.body.appendChild(lugarNoCabecalho);
});
afterEach(() => {
  cleanup();
  lugarNoCabecalho.remove();
});

const tabela = () => within(screen.getByTestId("agentes-tabela"));

describe("lista de agentes", () => {
  it("põe «Novo agente» no cabeçalho da casca, e a página não escreve <h1>", () => {
    const { container } = montar([PUBLICADO]);
    const botao = within(lugarNoCabecalho).getByRole("link", { name: "Novo agente" });
    expect(botao).toHaveAttribute("href", "/app/ai/agents/new");
    expect(container.querySelector("h1")).toBeNull();
  });

  it("quem só lê não ganha «Novo agente» nem menu, e a linha diz «Visualizar»", () => {
    montar([PUBLICADO], false);
    expect(within(lugarNoCabecalho).queryByRole("link", { name: "Novo agente" })).toBeNull();
    expect(tabela().queryByRole("button", { name: "Menu de ações" })).toBeNull();
    expect(tabela().getByRole("link", { name: "Visualizar" })).toHaveAttribute(
      "href",
      "/app/ai/agents/a1",
    );
  });

  it("«Testar» só existe para o agente com versão publicada, e abre a aba de teste", () => {
    montar([PUBLICADO, RASCUNHO]);
    const testar = tabela().getAllByRole("link", { name: "Testar" });
    expect(testar).toHaveLength(1);
    expect(testar[0]).toHaveAttribute("href", "/app/ai/agents/a1?aba=teste");
    // O rascunho continua com «Editar»: a linha não fica sem ação.
    expect(tabela().getAllByRole("link", { name: "Editar" })).toHaveLength(2);
  });

  it("mostra a situação real de cada agente", () => {
    montar([PUBLICADO, RASCUNHO]);
    expect(tabela().getByLabelText("status: Publicado")).toBeInTheDocument();
    expect(tabela().getByLabelText("status: Rascunho")).toBeInTheDocument();
  });

  it("no celular cada agente é um cartão dentro de um item de lista, com o menu", () => {
    montar([PUBLICADO]);
    const cartoes = within(screen.getByTestId("agentes-cartoes"));
    const item = cartoes.getByRole("listitem");
    expect(within(item).getByText("Recepção")).toBeInTheDocument();
    expect(within(item).getByRole("button", { name: "Menu de ações" })).toBeInTheDocument();
  });

  it("a busca filtra pelo nome, e sem resultado oferece limpar os filtros", async () => {
    const user = userEvent.setup();
    montar([PUBLICADO, RASCUNHO]);
    const busca = screen.getByRole("searchbox", { name: "Buscar agentes" });

    await user.type(busca, "pós");
    expect(tabela().queryByText("Recepção")).toBeNull();
    expect(tabela().getByText("Pós-venda")).toBeInTheDocument();

    await user.clear(busca);
    await user.type(busca, "zzz");
    expect(screen.queryByTestId("agentes-tabela")).toBeNull();
    const vazio = within(screen.getByTestId("agentes-sem-resultado"));
    await user.click(vazio.getByRole("button", { name: "Limpar filtros" }));
    expect(tabela().getByText("Recepção")).toBeInTheDocument();
  });

  it("lista vazia: diz o que fazer e leva para criar", () => {
    montar([]);
    const vazio = within(screen.getByTestId("agentes-vazio"));
    expect(vazio.getByText("Nenhum agente configurado")).toBeInTheDocument();
    expect(vazio.getByRole("link", { name: "Novo agente" })).toHaveAttribute(
      "href",
      "/app/ai/agents/new",
    );
  });

  it("carregando: esqueleto no lugar da lista, sem dizer que está vazia", () => {
    lista.data = undefined as unknown as unknown[];
    lista.isLoading = true;
    render(
      <IdiomaProvider locale="pt-BR">
        <AgentsList initialData={[]} canWrite />
      </IdiomaProvider>,
    );
    expect(screen.getByTestId("agentes-carregando")).toBeInTheDocument();
    expect(screen.queryByTestId("agentes-vazio")).toBeNull();
  });
});
