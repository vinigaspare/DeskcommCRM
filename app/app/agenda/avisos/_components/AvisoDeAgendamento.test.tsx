/**
 * AVISOS DE AGENDAMENTO no desenho da base E (Etapa 7).
 *
 * A tela mudou de arrumação e não de comportamento. Estes casos travam o que a
 * arrumação podia quebrar sem ninguém ver: o botão Salvar foi para o cabeçalho
 * da casca e continua mandando o MESMO corpo, os interruptores mexem no mesmo
 * estado, e carregando, erro e vazio continuam sendo três coisas diferentes.
 *
 * Nenhum caso manda mensagem: os três hooks são dublês.
 */
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { EstadoDaTelaDoAvisoDeAgendamento } from "@/lib/agenda/tela-do-aviso-de-agendamento";

import { AvisoDeAgendamento } from "./AvisoDeAgendamento";

const consulta = vi.hoisted(() => ({
  atual: {} as Record<string, unknown>,
  salvar: vi.fn(),
  testar: vi.fn(),
  refetch: vi.fn(),
}));

vi.mock("@/hooks/i18n/useT", () => ({ useT: () => (s: string) => s }));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock("@/hooks/contacts/useTelefoneExemplo", () => ({
  useTelefoneExemplo: () => "+55 11 99999-0000",
}));
vi.mock("@/hooks/agenda/useAvisoDeAgendamento", () => ({
  useAvisoDeAgendamento: () => consulta.atual,
  useSalvarAvisoDeAgendamento: () => ({ mutateAsync: consulta.salvar, isPending: false }),
  useTestarAvisoDeAgendamento: () => ({
    mutateAsync: consulta.testar,
    isPending: false,
    data: undefined,
  }),
}));

const ESTADO: EstadoDaTelaDoAvisoDeAgendamento = {
  config: null,
  aviso_de_caso: { destino_mascarado: "•••• 8888", channel_session_id: "canal-1" },
  conexoes: [{ id: "canal-1", nome: "Recepção", status: "WORKING", aceitaMensagemLivre: true }],
  entregas: [],
  fuso: "America/Sao_Paulo",
};

function comDados(estado: EstadoDaTelaDoAvisoDeAgendamento) {
  consulta.atual = {
    data: estado,
    isLoading: false,
    error: null,
    refetch: consulta.refetch,
    isFetching: false,
  };
}

// O lugar que a casca oferece ao botão principal: fora dela `NoCabecalho` não desenha nada.
let lugar: HTMLElement;
beforeEach(() => {
  lugar = document.createElement("div");
  lugar.setAttribute("data-cabecalho-direita", "");
  document.body.appendChild(lugar);
  consulta.salvar.mockReset().mockResolvedValue(ESTADO);
  consulta.testar.mockReset();
  consulta.refetch.mockReset();
});
afterEach(() => {
  cleanup();
  lugar.remove();
});

describe("aviso de agendamento, base E", () => {
  it("carregando desenha as duas colunas, sem formulário", () => {
    consulta.atual = {
      data: undefined,
      isLoading: true,
      error: null,
      refetch: consulta.refetch,
      isFetching: true,
    };
    const { container } = render(<AvisoDeAgendamento />);
    expect(container.querySelector("[aria-busy]")).toBeTruthy();
    expect(screen.queryByRole("switch")).toBeNull();
    expect(lugar.querySelector("button")).toBeNull();
  });

  it("erro de leitura oferece tentar de novo, e não um formulário vazio", () => {
    consulta.atual = {
      data: undefined,
      isLoading: false,
      error: new Error("x"),
      refetch: consulta.refetch,
      isFetching: false,
    };
    render(<AvisoDeAgendamento />);
    expect(screen.getByRole("alert")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Tentar de novo" }));
    expect(consulta.refetch).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("switch")).toBeNull();
  });

  it("Salvar mora no cabeçalho da casca e manda o mesmo corpo de antes", async () => {
    comDados(ESTADO);
    render(<AvisoDeAgendamento />);

    const salvar = screen.getByTestId("salvar-aviso-de-agendamento");
    expect(lugar.contains(salvar)).toBe(true);
    expect(salvar.getAttribute("aria-label")).toBe("Salvar");

    // Sem configuração e com aviso de caso: nasce usando o número do caso, desligado.
    fireEvent.click(
      screen.getByRole("switch", { name: "Receber avisos de agendamento no WhatsApp" }),
    );
    fireEvent.click(salvar);

    await waitFor(() =>
      expect(consulta.salvar).toHaveBeenCalledWith({
        usa_numero_do_aviso_de_caso: true,
        ligado: true,
      }),
    );
  });

  it("desligar o número do caso mostra a conexão e o número, e trava o Salvar sem destino", () => {
    comDados(ESTADO);
    render(<AvisoDeAgendamento />);
    expect(screen.queryByLabelText("Número que recebe os avisos")).toBeNull();

    fireEvent.click(screen.getByRole("switch", { name: "Usar o mesmo número do aviso de caso" }));

    expect(screen.getByLabelText("Número que recebe os avisos")).toBeTruthy();
    expect((screen.getByTestId("salvar-aviso-de-agendamento") as HTMLButtonElement).disabled).toBe(
      true,
    );
    // Sem destino, o aviso não pode ser ligado.
    expect(
      (
        screen.getByRole("switch", {
          name: "Receber avisos de agendamento no WhatsApp",
        }) as HTMLButtonElement
      ).disabled,
    ).toBe(true);
  });

  it("sem aviso nenhum, a lista diz o que fazer; com aviso, mostra a linha", () => {
    comDados(ESTADO);
    const { unmount } = render(<AvisoDeAgendamento />);
    expect(screen.getByText("Nenhum aviso ainda")).toBeTruthy();
    unmount();

    comDados({
      ...ESTADO,
      entregas: [
        {
          id: "e1",
          tipo: "evento",
          evento: "appointment.created",
          dia: null,
          destino_mascarado: "•••• 8888",
          status: "sent",
          erro_codigo: null,
          enviado_em: "2026-11-16T13:20:00Z",
          created_at: "2026-11-16T13:20:00Z",
        },
      ],
    });
    render(<AvisoDeAgendamento />);
    expect(screen.queryByText("Nenhum aviso ainda")).toBeNull();
    expect(screen.getByText("Novo agendamento")).toBeTruthy();
    expect(screen.getByText("•••• 8888")).toBeTruthy();
  });
});
