import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

vi.mock("@/hooks/auth/AuthProvider", () => ({ useUser: () => ({ id: "u-eu" }) }));
vi.mock("@/hooks/inbox/useAssignableMembers", () => ({
  useAssignableMembers: () => ({
    data: [
      { user_id: "u-eu", role: "agent", full_name: "Eu Mesmo" },
      { user_id: "u-ana", role: "agent", full_name: "Ana" },
      { user_id: "u-lucas", role: "agent", full_name: "Lucas" },
    ],
  }),
}));

import { CampoDaMensagem } from "./_campo";

function montar(props: Partial<Parameters<typeof CampoDaMensagem>[0]> = {}) {
  const onEnviar = vi.fn(async () => true);
  render(<CampoDaMensagem placeholder="Mensagem em #geral" onEnviar={onEnviar} {...props} />);
  return { onEnviar, campo: screen.getByTestId("campo-do-chat") as HTMLTextAreaElement };
}

describe("chat da equipe: a caixa de escrever", () => {
  it("enviar fica desligado sem texto e manda com Enter", async () => {
    const { onEnviar, campo } = montar();
    const enviar = screen.getByRole("button", { name: "Enviar" }) as HTMLButtonElement;
    expect(enviar.disabled).toBe(true);
    fireEvent.change(campo, { target: { value: "bom dia" } });
    expect(enviar.disabled).toBe(false);
    fireEvent.keyDown(campo, { key: "Enter" });
    await vi.waitFor(() => expect(onEnviar).toHaveBeenCalledWith("bom dia"));
    await vi.waitFor(() => expect(campo.value).toBe(""));
  });

  it("Shift+Enter não manda", () => {
    const { onEnviar, campo } = montar();
    fireEvent.change(campo, { target: { value: "linha" } });
    fireEvent.keyDown(campo, { key: "Enter", shiftKey: true });
    expect(onEnviar).not.toHaveBeenCalled();
  });

  it("o botão do arroba abre a lista de colegas, e a escolha grava o id no corpo", async () => {
    const { onEnviar, campo } = montar();
    expect(screen.queryByRole("listbox")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Mencionar alguém" }));
    expect(campo.value).toBe("@");
    const lista = screen.getByRole("listbox", { name: "Atendentes para mencionar" });
    // Quem escreve não se menciona.
    expect([...lista.querySelectorAll("[role=option]")].map((o) => o.textContent)).toEqual([
      "Ana",
      "Lucas",
    ]);
    fireEvent.click(screen.getByRole("option", { name: "Ana" }));
    expect(campo.value).toBe("@Ana ");
    fireEvent.keyDown(campo, { key: "Enter" });
    await vi.waitFor(() => expect(onEnviar).toHaveBeenCalledWith("@[Ana](mencao:u-ana)"));
  });

  it("na conversa direta o arroba só oferece a outra pessoa", () => {
    montar({ mencionaveis: ["u-lucas"] });
    fireEvent.click(screen.getByRole("button", { name: "Mencionar alguém" }));
    expect(screen.getAllByRole("option").map((o) => o.textContent)).toEqual(["Lucas"]);
  });

  it("canal arquivado desliga campo, arroba e enviar", () => {
    const { campo } = montar({ desabilitado: true });
    expect(campo.disabled).toBe(true);
    expect(
      (screen.getByRole("button", { name: "Mencionar alguém" }) as HTMLButtonElement).disabled,
    ).toBe(true);
    expect((screen.getByRole("button", { name: "Enviar" }) as HTMLButtonElement).disabled).toBe(
      true,
    );
  });

  it("o clipe só existe para quem pode mandar arquivo", () => {
    montar();
    expect(screen.queryByRole("button", { name: "Anexar arquivo" })).toBeNull();
    expect(screen.queryByTestId("anexo-do-chat")).toBeNull();
  });

  it("com arquivo escolhido, manda pelo caminho dos anexos e deixa tirar antes", async () => {
    const onEnviarComAnexos = vi.fn(async () => true);
    const { onEnviar } = montar({ onEnviarComAnexos });
    const entrada = screen.getByTestId("anexo-do-chat") as HTMLInputElement;
    const foto = new File(["x"], "foto.png", { type: "image/png" });
    const pdf = new File(["y"], "tabela.pdf", { type: "application/pdf" });
    fireEvent.change(entrada, { target: { files: [foto, pdf] } });
    expect(screen.getAllByTestId("arquivo-escolhido").map((li) => li.textContent)).toEqual([
      "foto.png",
      "tabela.pdf",
    ]);
    fireEvent.click(screen.getByRole("button", { name: "Tirar foto.png" }));
    expect(screen.getAllByTestId("arquivo-escolhido")).toHaveLength(1);
    fireEvent.click(screen.getByRole("button", { name: "Enviar" }));
    await vi.waitFor(() => expect(onEnviarComAnexos).toHaveBeenCalledWith("", [pdf]));
    expect(onEnviar).not.toHaveBeenCalled();
  });
});
