/**
 * A aba "Eventos para as plataformas" (Nautilus 5.4), pela tela.
 *
 * Modos de falha vigiados: salvar regra sem nome ou sem plataforma (o erro tem
 * de aparecer embaixo do campo, antes da ida ao servidor); a regra salva sem a
 * etapa; e o aviso do #2457 sumindo na tela nova (sem conexão direta da Meta,
 * evento fora do canal não tem por onde sair).
 */
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ salvar: vi.fn(), refresh: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: mocks.refresh }) }));
vi.mock("@/app/actions/settings/regrasDeEvento", () => ({
  salvarRegraDeEvento: mocks.salvar,
  excluirRegraDeEvento: vi.fn(),
  enviarEventoDeTeste: vi.fn(),
}));
vi.mock("@/app/actions/settings/acoesDeConversaoGoogle", () => ({
  listarAcoesDeConversaoGoogle: vi.fn(async () => ({ ok: true, dados: [] })),
}));

import { EventosParaAsPlataformas } from "@/app/app/settings/conversoes/_eventos";

const plataformas = {
  meta: { conectada: true, modoDeTeste: false },
  google: { conectada: false },
  tiktok: { conectada: false, modoDeTeste: false },
};

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

function tela(metaDireta = true) {
  render(
    <EventosParaAsPlataformas
      regras={[]}
      etapas={[{ id: "11111111-1111-4111-8111-111111111111", nome: "Orçamento enviado", funil: "Vendas" }]}
      metaDireta={metaDireta}
      plataformas={plataformas}
      leadNoCliqueLigado={false}
    />,
  );
}

describe("a aba de eventos", () => {
  it("mostra as regras fixas e o vazio que ensina", () => {
    tela();
    expect(screen.getByText("Sempre enviados")).toBeTruthy();
    expect(screen.getByText(/Nenhuma regra ainda/)).toBeTruthy();
  });

  it("salvar vazio mostra o erro embaixo do campo e não chama o servidor", async () => {
    tela();
    fireEvent.click(screen.getByRole("button", { name: /Nova regra/ }));
    fireEvent.click(await screen.findByRole("button", { name: "Salvar regra" }));
    expect(await screen.findByText("Dê um nome à regra.")).toBeTruthy();
    expect(screen.getByText("Ligue ao menos uma plataforma.")).toBeTruthy();
    expect(mocks.salvar).not.toHaveBeenCalled();
  });

  it("com nome e a Meta ligada, salva com o evento escolhido", async () => {
    mocks.salvar.mockResolvedValue({ ok: true, id: "x" });
    tela();
    fireEvent.click(screen.getByRole("button", { name: /Nova regra/ }));
    fireEvent.change(await screen.findByLabelText(/Nome da regra/), { target: { value: "Contato novo" } });
    const [meta] = screen.getAllByRole("switch");
    fireEvent.click(meta!);
    fireEvent.click(screen.getByRole("button", { name: "Salvar regra" }));
    await waitFor(() => expect(mocks.salvar).toHaveBeenCalledOnce());
    expect(mocks.salvar.mock.calls[0]).toEqual([
      null,
      expect.objectContaining({
        nome: "Contato novo",
        gatilho: "novo_negocio",
        meta: { ligada: true, evento: "Lead" },
        google: expect.objectContaining({ ligada: false }),
      }),
    ]);
  });

  it("sem a conexão direta da Meta, evento fora do canal ganha o aviso na hora", async () => {
    tela(false);
    fireEvent.click(screen.getByRole("button", { name: /Nova regra/ }));
    const [meta] = await screen.findAllByRole("switch");
    fireEvent.click(meta!);
    expect(await screen.findByText(/Sem a conexão direta da Meta, este evento não tem por onde sair/)).toBeTruthy();
  });
});
