/**
 * Na ficha do negócio, a chamada de voz pelo WhatsApp (spec 18, WaCalls) fica ao
 * lado do "Eu ligo" e do "IA liga": diz por onde sai, e some quando a empresa
 * não ligou nem pareou a voz. O clique disca para o contato do negócio.
 */
import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const estado = vi.hoisted(() => ({
  status: { configured: true, paired: true } as { configured: boolean; paired: boolean } | undefined,
  chamada: null as null | { status: string },
  discou: [] as string[],
}));

vi.mock("@/hooks/i18n/useT", () => ({ useT: () => (chave: string) => chave }));
vi.mock("@/hooks/voice/useVoiceSessionStatus", () => ({ useVoiceSessionStatus: () => ({ data: estado.status }) }));
vi.mock("@/components/voice/VoiceCallContext", () => ({
  useVoiceCall: () => ({ call: estado.chamada, startCall: async (id: string) => void estado.discou.push(id) }),
}));

import { DialButton } from "@/components/voice/DialButton";

beforeEach(() => {
  estado.status = { configured: true, paired: true };
  estado.chamada = null;
  estado.discou = [];
});

describe("Ligar pelo WhatsApp, na ficha", () => {
  it("com a voz pareada, diz por onde sai e disca para o contato do negócio", () => {
    render(<DialButton contactId="contato-1" hasPhone naFicha />);
    const botao = screen.getByTestId("ligar-pelo-whatsapp");
    expect(botao.textContent).toBe("Ligar pelo WhatsApp");
    fireEvent.click(botao);
    expect(estado.discou).toEqual(["contato-1"]);
  });

  it("some quando a empresa não pareou a voz", () => {
    estado.status = { configured: true, paired: false };
    const { container } = render(<DialButton contactId="contato-1" hasPhone naFicha />);
    expect(container.innerHTML).toBe("");
  });

  it("fora da ficha segue o \"Chamar\" de sempre, e em ligação trava", () => {
    estado.chamada = { status: "connected" };
    render(<DialButton contactId="contato-1" hasPhone />);
    const botao = screen.getByRole("button");
    expect(botao.textContent).toBe("Em ligação");
    expect((botao as HTMLButtonElement).disabled).toBe(true);
  });
});
