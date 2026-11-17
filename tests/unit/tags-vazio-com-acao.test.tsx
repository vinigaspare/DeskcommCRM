/**
 * O VAZIO DA TELA DE TAGS TEM O QUE FAZER (base E, Etapa 9).
 *
 * Etiqueta não se cria nesta tela: ela nasce do uso. Por isso os dois vazios
 * dizem coisas diferentes, e cada um leva a um lugar: a busca sem resultado
 * volta para a lista inteira, e a organização sem etiqueta vai para as conversas.
 */
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));

import { PainelDeTags } from "@/app/app/settings/tags/_painel";

function montar(busca?: string) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <PainelDeTags tags={[]} idioma="pt-BR" paginado busca={busca} />
    </QueryClientProvider>,
  );
}

describe("vazio da tela de etiquetas", () => {
  it("busca sem resultado oferece voltar para a lista inteira", () => {
    montar("nao-existe");
    expect(screen.getByText("Nenhuma etiqueta encontrada.")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Ver todas as etiquetas" })).toHaveAttribute(
      "href",
      "/app/settings/tags",
    );
    expect(screen.queryByRole("table")).toBeNull();
  });

  it("organização sem etiqueta explica de onde elas vêm e leva às conversas", () => {
    montar();
    expect(screen.getByText(/Elas aparecem aqui conforme os agentes/)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Abrir as conversas" })).toHaveAttribute(
      "href",
      "/app/inbox",
    );
  });
});
