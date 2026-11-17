// app/app/products/_client.test.tsx
//
// O desenho novo da tela de produtos (base E): os botões da tela moram no
// cabeçalho da casca, o formulário e o painel do produto abrem em gaveta, e o
// interruptor da linha liga e desliga o produto.
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/api/client", () => ({ apiClient: { post: vi.fn(), patch: vi.fn(), put: vi.fn() } }));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock("@/components/feedback/ApiErrorToast", () => ({ showApiError: vi.fn() }));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: vi.fn(), push: vi.fn(), replace: vi.fn() }),
}));
vi.mock("@/hooks/i18n/useT", () => ({ useT: () => (s: string) => s }));

import { apiClient } from "@/lib/api/client";
import type { Produto } from "@/lib/schemas/produtos";

import { ProdutosClient } from "./_client";

const TEXTOS = {
  titulo: "Produtos",
  subtitulo: "Aviso do catálogo",
  vazio: "vazio",
  vazioDica: "dica",
};

function produto(over: Partial<Produto> = {}): Produto {
  return {
    id: "11111111-1111-4111-8111-111111111111",
    codigo: "IP15",
    nome: "iPhone 15",
    descricao: null,
    marca: null,
    categoria: "Celular",
    preco_cents: 24990,
    moeda: "BRL",
    custo_cents: null,
    controla_estoque: false,
    quantidade: 0,
    ativo: true,
    origem: "manual",
    imagem_url: null,
    fotos: [],
    updated_at: "2026-09-03T00:00:00.000Z",
    ...over,
  };
}

function tela(produtos: Produto[], podeEditar = true) {
  return render(
    <ProdutosClient
      inicial={produtos}
      total={produtos.length}
      pagina={1}
      porPagina={50}
      buscaInicial=""
      urlsDasFotos={{}}
      podeEditar={podeEditar}
      textos={TEXTOS}
    />,
  );
}

// `NoCabecalho` só desenha dentro do lugar que a casca oferece.
let lugarNoCabecalho: HTMLElement;
beforeEach(() => {
  vi.clearAllMocks();
  lugarNoCabecalho = document.createElement("div");
  lugarNoCabecalho.setAttribute("data-cabecalho-direita", "");
  document.body.appendChild(lugarNoCabecalho);
});
afterEach(() => lugarNoCabecalho.remove());

describe("tela de produtos no desenho novo", () => {
  it("a página não escreve <h1>: o título é do cabeçalho da casca", () => {
    const { container } = tela([produto()]);
    expect(container.querySelector("h1")).toBeNull();
    expect(screen.getByText("Aviso do catálogo")).toBeInTheDocument();
  });

  it("os botões da tela ficam no cabeçalho, e Novo produto abre o formulário em gaveta", () => {
    tela([produto()]);
    const cabecalho = within(lugarNoCabecalho);
    expect(cabecalho.getByTestId("importar-planilha")).toBeInTheDocument();
    expect(screen.queryByTestId("form-produto")).toBeNull();

    fireEvent.click(cabecalho.getByTestId("novo-produto"));

    const gaveta = screen.getByRole("dialog", { name: "Novo produto" });
    expect(within(gaveta).getByTestId("form-produto")).toBeInTheDocument();
    expect(within(gaveta).getByTestId("salvar-produto")).toBeInTheDocument();
  });

  it("quem só vê não ganha botão no cabeçalho, nem porta de editar na linha", () => {
    tela([produto()], false);
    expect(lugarNoCabecalho.childElementCount).toBe(0);
    expect(screen.queryByTestId("editar-IP15")).toBeNull();
    expect(screen.queryByTestId("abrir-fotos-IP15")).toBeNull();
    expect(screen.queryByTestId("alternar-IP15")).toBeNull();
    expect(screen.getByText("Celular")).toBeInTheDocument();
  });

  it("a miniatura abre o painel nas fotos, e o painel troca para os dados", () => {
    tela([produto()]);
    const miniatura = screen.getByTestId("abrir-fotos-IP15");
    expect(miniatura).toHaveTextContent("Fotos (0)");

    fireEvent.click(miniatura);

    expect(screen.getByTestId("fotos-IP15")).toBeInTheDocument();
    expect(screen.queryByTestId("edicao-IP15")).toBeNull();
    expect(miniatura).toHaveAttribute("aria-expanded", "true");

    fireEvent.click(screen.getByRole("button", { name: "Dados" }));
    expect(screen.getByTestId("edicao-IP15")).toBeInTheDocument();
    expect(screen.queryByTestId("fotos-IP15")).toBeNull();
  });

  it("o interruptor da linha desativa o produto pela mesma rota de antes", async () => {
    const p = produto();
    tela([p]);
    fireEvent.click(screen.getByTestId("alternar-IP15"));
    await waitFor(() =>
      expect(apiClient.patch).toHaveBeenCalledWith(`/api/v1/products/${p.id}`, { ativo: false }),
    );
  });

  it("catálogo vazio diz o que fazer e oferece o cadastro a quem pode", () => {
    tela([]);
    const vazio = within(screen.getByTestId("produtos-vazio"));
    expect(vazio.getByText("vazio")).toBeInTheDocument();
    fireEvent.click(vazio.getByRole("button", { name: "Novo produto" }));
    expect(screen.getByTestId("form-produto")).toBeInTheDocument();
  });
});
