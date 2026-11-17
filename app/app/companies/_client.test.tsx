/**
 * Base E, Etapa 4: a lista de empresas em mestre e detalhe.
 *
 * O que estes casos seguram: a linha continua sendo link para a ficha (é o
 * caminho do celular e de quem abre em nova aba), o botão principal mora no
 * cabeçalho da casca, e no computador o clique abre o detalhe ao lado em vez de
 * sair da lista.
 */
import "@testing-library/jest-dom/vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/hooks/i18n/useT", () => ({ useT: () => (texto: string) => texto }));

import { CompaniesListClient } from "./_client";

const EMPRESAS = [
  {
    id: "e-1",
    trade_name: "Metalúrgica Campinas",
    legal_name: "Metalúrgica Campinas Indústria Ltda.",
    cnpj: "12.345.678/0001-90",
    city: "Campinas",
    state: "SP",
    registration_status: "ATIVA",
    enrichment_status: "completed",
    updated_at: "2026-11-14T12:00:00Z",
  },
  {
    id: "e-2",
    trade_name: null,
    legal_name: "Grupo Viver Bem",
    cnpj: null,
    city: null,
    state: null,
    registration_status: null,
    enrichment_status: "pending",
    updated_at: "2026-11-10T12:00:00Z",
  },
];

const DETALHE = {
  company: { ...EMPRESAS[0], street: "Rua A", number: "10", district: "Centro" },
  people: [{ id: "v-1", job_title: "RH", people: { id: "p-1", full_name: "Mariana Lopes" } }],
  contacts: [],
};

function resposta(ok: boolean, payload: unknown) {
  return { ok, json: async () => payload } as Response;
}

function simularLargura(larga: boolean) {
  window.matchMedia = ((consulta: string) => ({
    matches: larga,
    media: consulta,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  })) as unknown as typeof window.matchMedia;
}

let lugarNoCabecalho: HTMLElement;
let empresas: typeof EMPRESAS;

beforeEach(() => {
  empresas = EMPRESAS;
  lugarNoCabecalho = document.createElement("div");
  lugarNoCabecalho.setAttribute("data-cabecalho-direita", "");
  document.body.appendChild(lugarNoCabecalho);
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string) => {
      if (url.startsWith("/api/v1/companies/e-")) return resposta(true, { data: DETALHE });
      return resposta(true, { data: empresas });
    }),
  );
});
afterEach(() => {
  cleanup();
  lugarNoCabecalho.remove();
  vi.unstubAllGlobals();
});

describe("lista de empresas (base E)", () => {
  it("cada linha é link para a ficha, com CNPJ, cidade e situação", async () => {
    simularLargura(false);
    render(<CompaniesListClient />);
    const lista = await screen.findByTestId("lista-de-empresas");
    const primeira = within(lista).getByRole("link", { name: /Metalúrgica Campinas/ });
    expect(primeira).toHaveAttribute("href", "/app/companies/e-1");
    expect(primeira).toHaveTextContent("12.345.678/0001-90");
    expect(primeira).toHaveTextContent("Campinas/SP");
    expect(primeira).toHaveTextContent("ATIVA");
    // Sem nome fantasia vale a razão social; sem situação cadastral, o enriquecimento.
    const segunda = within(lista).getByRole("link", { name: /Grupo Viver Bem/ });
    expect(segunda).toHaveTextContent("Sem CNPJ");
    expect(segunda).toHaveTextContent("Aguardando dados do CNPJ");
    // No celular não há detalhe ao lado: a linha leva à ficha.
    expect(screen.queryByTestId("painel-da-empresa")).toBeNull();
  });

  it("o botão principal e a porta das importações ficam no cabeçalho da casca", async () => {
    simularLargura(false);
    render(<CompaniesListClient />);
    await screen.findByTestId("lista-de-empresas");
    const cabecalho = within(lugarNoCabecalho);
    expect(cabecalho.getByRole("link", { name: "Importar" })).toHaveAttribute(
      "href",
      "/app/imports",
    );
    fireEvent.click(cabecalho.getByRole("button", { name: "Nova empresa" }));
    expect(await screen.findByRole("dialog")).toHaveTextContent("Consultar CNPJ");
    // A tela não repete o título: o <h1> é da casca.
    expect(screen.queryByRole("heading", { level: 1 })).toBeNull();
  });

  it("no computador o clique abre o detalhe ao lado, sem sair da lista", async () => {
    simularLargura(true);
    render(<CompaniesListClient />);
    const painel = await screen.findByTestId("painel-da-empresa");
    expect(painel).toHaveTextContent("Metalúrgica Campinas Indústria Ltda.");
    expect(within(painel).getByRole("link", { name: /Mariana Lopes/ })).toHaveAttribute(
      "href",
      "/app/people/p-1",
    );
    expect(within(painel).getByRole("link", { name: "Abrir ficha" })).toHaveAttribute(
      "href",
      "/app/companies/e-1",
    );
    const segunda = screen.getByRole("link", { name: /Grupo Viver Bem/ });
    const clique = fireEvent.click(segunda);
    // `false` é o clique com a navegação cancelada: a escolha ficou na lista.
    expect(clique).toBe(false);
    expect(segunda).toHaveAttribute("aria-current", "true");
  });

  it("sem empresa nenhuma, o vazio diz o que fazer", async () => {
    simularLargura(true);
    empresas = [];
    render(<CompaniesListClient />);
    expect(await screen.findByText("Nenhuma empresa ainda.")).toBeVisible();
    // O do cabeçalho e o do vazio: os dois abrem o mesmo cadastro.
    expect(screen.getAllByRole("button", { name: "Nova empresa" })).toHaveLength(2);
    expect(screen.queryByTestId("painel-da-empresa")).toBeNull();
  });

  it("as três telas do cadastro trocam por link, com a atual marcada", async () => {
    simularLargura(false);
    render(<CompaniesListClient />);
    const abas = within(screen.getByRole("navigation", { name: "Cadastro de empresas" }));
    expect(abas.getByRole("link", { name: "Empresas" })).toHaveAttribute("aria-current", "page");
    expect(abas.getByRole("link", { name: "Pessoas" })).toHaveAttribute("href", "/app/people");
    expect(abas.getByRole("link", { name: "Importações" })).toHaveAttribute("href", "/app/imports");
  });
});
