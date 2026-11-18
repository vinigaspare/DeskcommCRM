import { fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import type { MensagemDoChat as Mensagem } from "@/lib/chat-da-equipe/regras";

vi.mock("@/hooks/auth/AuthProvider", () => ({ useUser: () => ({ id: "u-eu" }) }));

import { MensagemDoChat } from "./_mensagem";

const mensagem = (extra: Partial<Mensagem> = {}): Mensagem => ({
  id: "m1",
  canal_id: "c1",
  resposta_a: null,
  autor_id: "u-lucas",
  autor_nome: "Lucas",
  corpo: "@[Ana](mencao:u-ana) e @[Eu Mesmo](mencao:u-eu), a Juliana quer sábado às 9h.",
  mencionados: ["u-ana", "u-eu"],
  created_at: "2026-11-16T12:15:00Z",
  ...extra,
});

describe("chat da equipe: a mensagem", () => {
  it("escreve nome, hora e o corpo com a menção em pílula", () => {
    render(<MensagemDoChat mensagem={mensagem()} />);
    const linha = screen.getByTestId("mensagem-do-chat");
    expect(within(linha).getByText("Lucas")).toBeTruthy();
    expect(linha.querySelector("time")?.getAttribute("datetime")).toBe("2026-11-16T12:15:00Z");
    const mencoes = [...linha.querySelectorAll("[data-mencao]")];
    expect(mencoes.map((m) => m.textContent)).toEqual(["@Ana", "@Eu Mesmo"]);
    // O token não chega à tela.
    expect(linha.textContent).not.toContain("mencao:");
    // A menção de quem está olhando tem cor própria; a dos outros, a de destaque.
    expect(mencoes[0]!.className).toContain("bg-accent-soft");
    expect(mencoes[1]!.className).toContain("bg-warning-bg");
    for (const m of mencoes) expect(m.className).toContain("rounded-full");
  });

  it("o resumo do fio aparece só com resposta, e abre o fio", () => {
    const onAbrirFio = vi.fn();
    const { rerender } = render(
      <MensagemDoChat
        mensagem={mensagem()}
        fio={{ respostas: 0, ultima_resposta_em: null }}
        onAbrirFio={onAbrirFio}
      />,
    );
    expect(screen.queryByTestId("resumo-do-fio")).toBeNull();
    rerender(
      <MensagemDoChat
        mensagem={mensagem()}
        fio={{ respostas: 3, ultima_resposta_em: "2026-11-16T12:30:00Z" }}
        onAbrirFio={onAbrirFio}
      />,
    );
    const resumo = screen.getByTestId("resumo-do-fio");
    expect(resumo.textContent).toContain("3 respostas");
    expect(resumo.textContent).toContain("última");
    fireEvent.click(resumo);
    expect(onAbrirFio).toHaveBeenCalledTimes(1);
  });

  it("só oferece editar e apagar a quem pode, e apagar pede confirmação", async () => {
    const onApagar = vi.fn(async () => undefined);
    const { rerender } = render(<MensagemDoChat mensagem={mensagem()} />);
    expect(screen.queryByRole("button", { name: "Editar" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Apagar" })).toBeNull();
    rerender(
      <MensagemDoChat mensagem={mensagem()} onEditar={async () => true} onApagar={onApagar} />,
    );
    expect(screen.getByRole("button", { name: "Editar" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Apagar" }));
    expect(onApagar).not.toHaveBeenCalled();
    const confirmacao = screen.getByRole("alertdialog", { name: "Apagar esta mensagem?" });
    fireEvent.click(within(confirmacao).getByRole("button", { name: "Apagar" }));
    expect(onApagar).toHaveBeenCalledTimes(1);
  });

  it("mensagem apagada não mostra corpo, anexo nem ações", () => {
    render(
      <MensagemDoChat
        mensagem={mensagem({
          apagada_em: "2026-11-16T13:00:00Z",
          corpo: "",
          anexos: [{ nome: "a.pdf", tipo: "application/pdf", tamanho: 10, imagem: false }],
        })}
        onEditar={async () => true}
        onApagar={async () => undefined}
        onAbrirFio={() => undefined}
      />,
    );
    expect(screen.getByTestId("mensagem-apagada")).toBeTruthy();
    expect(screen.queryByTestId("anexo-arquivo")).toBeNull();
    expect(screen.queryByRole("button", { name: "Editar" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Responder" })).toBeNull();
  });

  it("imagem vira bloco com miniatura e nome; arquivo comum vira link de baixar", () => {
    render(
      <MensagemDoChat
        mensagem={mensagem({
          anexos: [
            { nome: "material.jpg", tipo: "image/jpeg", tamanho: 2048, imagem: true },
            { nome: "tabela.pdf", tipo: "application/pdf", tamanho: 2048, imagem: false },
          ],
        })}
      />,
    );
    const imagem = screen.getByTestId("anexo-imagem");
    expect(imagem.getAttribute("aria-label")).toBe("Abrir imagem material.jpg");
    expect(imagem.textContent).toBe("material.jpg");
    const arquivo = screen.getByTestId("anexo-arquivo");
    expect(arquivo.getAttribute("download")).toBe("tabela.pdf");
    expect(arquivo.textContent).toContain("2 KB");
  });
});
