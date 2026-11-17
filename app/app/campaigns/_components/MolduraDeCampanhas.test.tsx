// app/app/campaigns/_components/MolduraDeCampanhas.test.tsx
/**
 * CAMPANHAS EM MESTRE E DETALHE (base E).
 *
 * O que este teste guarda é o que a tela NÃO pode fazer: montar o lado que não
 * aparece. No celular a lista e a campanha aberta são telas separadas; montar as
 * duas escondendo uma com CSS dispararia as consultas (e o polling) da escondida.
 */
import { render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { MolduraDeCampanhas } from "./MolduraDeCampanhas";

const lista = vi.hoisted(() => ({
  chamadas: 0,
  filtros: [] as Array<{ status?: string }>,
  campanhas: [] as Array<Record<string, unknown>>,
  isLoading: false,
  isError: false,
}));
let busca = "";

vi.mock("next/navigation", () => ({ useSearchParams: () => new URLSearchParams(busca) }));
vi.mock("@/hooks/i18n/useT", () => ({ useT: () => (chave: string) => chave }));
vi.mock("@/hooks/i18n/useLocaleDeData", () => ({ useTagDeIdioma: () => "pt-BR" }));
vi.mock("@/hooks/campanhas/useCampanhas", () => ({
  useCampanhas: (filtros: { status?: string }) => {
    lista.chamadas += 1;
    lista.filtros.push(filtros);
    return {
      data: lista.isLoading || lista.isError ? undefined : { pages: [{ data: lista.campanhas }] },
      isLoading: lista.isLoading,
      isError: lista.isError,
      hasNextPage: false,
      isFetchingNextPage: false,
      fetchNextPage: vi.fn(),
      refetch: vi.fn(),
    };
  },
}));

const campanha = (id: string, nome: string, extra: Record<string, unknown> = {}) => ({
  id,
  name: nome,
  status: "running",
  channel_session_id: "s1",
  canal: "whatsapp",
  snapshot_total: 10,
  snapshot_eligible: 10,
  snapshot_excluded: 0,
  scheduled_at: null,
  started_at: "2026-11-13T12:00:00Z",
  completed_at: null,
  cancelled_at: null,
  created_at: "2026-11-12T12:00:00Z",
  created_by: null,
  ...extra,
});

function telaDe(largura: "computador" | "celular") {
  window.matchMedia = ((consulta: string) => ({
    matches: largura === "computador",
    media: consulta,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  })) as unknown as typeof window.matchMedia;
}

const moldura = (abertaId: string | null) => (
  <MolduraDeCampanhas
    abertaId={abertaId}
    painel={(id) => <div data-testid="painel">{id}</div>}
    esqueletoDoPainel={<div data-testid="esqueleto-do-painel" />}
  />
);

// O botão principal mora no cabeçalho da CASCA, onde entra por `NoCabecalho`.
// Fora da casca ele não desenha nada: o teste põe na página o lugar que ela oferece.
let lugarNoCabecalho: HTMLElement;
beforeEach(() => {
  lugarNoCabecalho = document.createElement("div");
  lugarNoCabecalho.setAttribute("data-cabecalho-direita", "");
  document.body.appendChild(lugarNoCabecalho);
  lista.chamadas = 0;
  lista.filtros = [];
  lista.isLoading = false;
  lista.isError = false;
  lista.campanhas = [
    campanha("c1", "Reativar quem sumiu"),
    campanha("c2", "Novidades por e-mail", { canal: "email", status: "paused" }),
  ];
  busca = "";
});
afterEach(() => lugarNoCabecalho.remove());

describe("Campanhas em mestre e detalhe", () => {
  it("no computador, a lista abre com a primeira campanha já à direita", () => {
    telaDe("computador");
    render(moldura(null));
    const itens = within(screen.getByRole("list", { name: "Campanhas" })).getAllByRole("link");
    expect(itens.map((a) => a.getAttribute("href"))).toEqual([
      "/app/campaigns/c1",
      "/app/campaigns/c2",
    ]);
    expect(screen.getByTestId("painel")).toHaveTextContent("c1");
    expect(itens[0]).toHaveAttribute("aria-current", "true");
    expect(itens[1]).not.toHaveAttribute("aria-current");
    // O canal de cada uma, em palavra.
    expect(within(itens[0]!).getByText("WhatsApp")).toBeInTheDocument();
    expect(within(itens[1]!).getByText("E-mail")).toBeInTheDocument();
  });

  it("no celular, a lista não monta campanha nenhuma ao lado", () => {
    telaDe("celular");
    render(moldura(null));
    expect(screen.getByRole("list", { name: "Campanhas" })).toBeInTheDocument();
    expect(screen.queryByTestId("painel")).not.toBeInTheDocument();
  });

  it("no celular, a campanha aberta não busca a lista", () => {
    telaDe("celular");
    render(moldura("c2"));
    expect(screen.getByTestId("painel")).toHaveTextContent("c2");
    expect(lista.chamadas).toBe(0);
  });

  it("no computador, a campanha da URL é a destacada na lista", () => {
    telaDe("computador");
    render(moldura("c2"));
    const itens = within(screen.getByRole("list", { name: "Campanhas" })).getAllByRole("link");
    expect(itens[1]).toHaveAttribute("aria-current", "true");
    expect(itens[0]).not.toHaveAttribute("aria-current");
  });

  it("a situação da URL filtra a lista e segue no link de cada campanha", () => {
    telaDe("computador");
    busca = "situacao=paused";
    render(moldura(null));
    expect(lista.filtros[lista.filtros.length - 1]).toMatchObject({ status: "paused" });
    const itens = within(screen.getByRole("list", { name: "Campanhas" })).getAllByRole("link");
    expect(itens[0]).toHaveAttribute("href", "/app/campaigns/c1?situacao=paused");
  });

  it("situação inventada na URL não vira filtro", () => {
    telaDe("computador");
    busca = "situacao=qualquer-coisa";
    render(moldura(null));
    expect(lista.filtros[lista.filtros.length - 1]?.status).toBeUndefined();
  });

  it("sem campanha nenhuma: o convite com a ação, e nenhum painel", () => {
    telaDe("computador");
    lista.campanhas = [];
    render(moldura(null));
    expect(screen.getByText("Nenhuma campanha ainda.")).toBeInTheDocument();
    const convite = within(screen.getByTestId("lista-de-campanhas")).getByRole("link", {
      name: "Nova campanha",
    });
    expect(convite).toHaveAttribute("href", "/app/campaigns/new");
    expect(screen.queryByTestId("painel")).not.toBeInTheDocument();
    expect(screen.queryByTestId("esqueleto-do-painel")).not.toBeInTheDocument();
  });

  it("carregando: o esqueleto segura o lugar do painel", () => {
    telaDe("computador");
    lista.isLoading = true;
    render(moldura(null));
    expect(screen.getByTestId("esqueleto-do-painel")).toBeInTheDocument();
  });

  it("erro na lista: avisa e oferece tentar de novo", () => {
    telaDe("computador");
    lista.isError = true;
    render(moldura(null));
    expect(screen.getByText("Erro ao carregar as campanhas.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Tentar novamente" })).toBeInTheDocument();
  });

  it("os botões da tela entram no cabeçalho da casca", () => {
    telaDe("computador");
    render(moldura(null));
    const noCabecalho = within(lugarNoCabecalho);
    expect(noCabecalho.getByRole("link", { name: "Nova campanha" })).toHaveAttribute(
      "href",
      "/app/campaigns/new",
    );
    expect(noCabecalho.getByRole("link", { name: "Configuração" })).toHaveAttribute(
      "href",
      "/app/campaigns/settings",
    );
  });

  it("a página não escreve um segundo título principal", () => {
    telaDe("computador");
    const { container } = render(moldura(null));
    expect(container.querySelector("h1")).toBeNull();
  });
});
