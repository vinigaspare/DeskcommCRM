import { fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import type { AssignableMember } from "@/hooks/inbox/useAssignableMembers";
import type { CanalComContagem, CanalDoChat } from "@/lib/chat-da-equipe/regras";

import { ListaDoChat } from "./_lista";

const canal = (
  id: string,
  nome: string,
  extra: Partial<CanalComContagem> = {},
): CanalComContagem => ({
  id,
  tipo: "canal",
  nome,
  descricao: null,
  criado_por: null,
  arquivado_em: null,
  created_at: "2026-11-01T12:00:00Z",
  pessoa_a: null,
  pessoa_b: null,
  nao_lidas: 0,
  mencoes: 0,
  com: null,
  ...extra,
});

const pessoa = (user_id: string, full_name: string): AssignableMember => ({
  user_id,
  full_name,
  role: "agent",
});

function montar(props: Partial<Parameters<typeof ListaDoChat>[0]> = {}) {
  const acoes = {
    onTentarDeNovo: vi.fn(),
    onAlternarArquivados: vi.fn(),
    onAbrirCanal: vi.fn(),
    onConversarCom: vi.fn(),
    onNovoCanal: vi.fn(),
  };
  render(
    <ListaDoChat
      canais={[canal("c1", "geral"), canal("c2", "recepcao", { nao_lidas: 3, mencoes: 1 })]}
      diretas={[canal("d1", "", { tipo: "direta", nome: null, com: "u-lucas", nao_lidas: 120 })]}
      arquivados={[]}
      colegas={[pessoa("u-ana", "Ana"), pessoa("u-lucas", "Lucas"), pessoa("u-bia", "Bia")]}
      equipe={[
        { user_id: "u-ana", present: true },
        { user_id: "u-lucas", present: false },
      ]}
      canalId="c1"
      carregandoCanais={false}
      erroNosCanais={false}
      carregandoColegas={false}
      verArquivados={false}
      abrindoDireta={false}
      {...acoes}
      {...props}
    />,
  );
  return acoes;
}

describe("chat da equipe: a lista de canais e mensagens diretas", () => {
  it("tem os dois grupos, e nenhum título de tela (ele é da casca)", () => {
    montar();
    expect(screen.getByRole("complementary", { name: "Canais e mensagens diretas" })).toBeTruthy();
    expect(screen.getByRole("heading", { level: 2, name: "Canais" })).toBeTruthy();
    expect(screen.getByRole("heading", { level: 2, name: "Mensagens diretas" })).toBeTruthy();
    expect(screen.queryByRole("heading", { level: 1 })).toBeNull();
  });

  it("marca o canal aberto e não põe contador nele; o outro leva menção e não lidas", () => {
    const acoes = montar();
    const [geral, recepcao] = screen.getAllByTestId("canal-do-chat");
    expect(geral!.getAttribute("aria-current")).toBe("page");
    expect(geral!.textContent).toBe("# geral");
    expect(recepcao!.getAttribute("aria-current")).toBeNull();
    expect(recepcao!.textContent).toBe("# recepcao@13");
    fireEvent.click(recepcao!);
    expect(acoes.onAbrirCanal).toHaveBeenCalledWith("c2");
  });

  it("a direta mostra a presença que a equipe informou, e nada quando não informou", () => {
    const acoes = montar();
    const [ana, lucas, bia] = screen.getAllByTestId("direta-do-chat");
    expect(ana!.querySelector("[data-presenca]")?.getAttribute("data-presenca")).toBe("online");
    expect(within(ana!).getByText("online")).toBeTruthy();
    expect(lucas!.querySelector("[data-presenca]")?.getAttribute("data-presenca")).toBe("fora");
    expect(within(lucas!).getByText("offline")).toBeTruthy();
    expect(within(lucas!).getByText("99+")).toBeTruthy();
    expect(bia!.querySelector("[data-presenca]")).toBeNull();
    fireEvent.click(bia!);
    expect(acoes.onConversarCom).toHaveBeenCalledWith("u-bia");
  });

  it("carregando desenha esqueleto no lugar das linhas", () => {
    montar({ carregandoCanais: true, carregandoColegas: true });
    expect(screen.queryAllByTestId("canal-do-chat")).toHaveLength(0);
    expect(screen.queryAllByTestId("direta-do-chat")).toHaveLength(0);
    expect(document.querySelectorAll("[aria-busy] .ds-esqueleto").length).toBeGreaterThan(0);
  });

  it("erro na lista de canais oferece tentar de novo", () => {
    const acoes = montar({ erroNosCanais: true, canais: [] });
    fireEvent.click(screen.getByRole("button", { name: "Tentar de novo" }));
    expect(acoes.onTentarDeNovo).toHaveBeenCalledTimes(1);
  });

  it("sem canal nenhum, o vazio diz o que fazer e abre o Novo canal", () => {
    const acoes = montar({ canais: [], canalId: null });
    expect(screen.getByText("Nenhum canal ativo")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Novo canal" }));
    expect(acoes.onNovoCanal).toHaveBeenCalledTimes(1);
  });

  it("os arquivados só aparecem quando pedidos, e o botão diz o estado", () => {
    const arquivado: CanalDoChat = {
      ...canal("a1", "antigo"),
      arquivado_em: "2026-11-02T12:00:00Z",
    };
    const acoes = montar({ arquivados: [arquivado] });
    expect(screen.queryByRole("heading", { name: "Arquivados" })).toBeNull();
    const botao = screen.getByRole("button", { name: "Ver arquivados" });
    expect(botao.getAttribute("aria-expanded")).toBe("false");
    fireEvent.click(botao);
    expect(acoes.onAlternarArquivados).toHaveBeenCalledTimes(1);
  });

  it("com os arquivados abertos, a linha abre o canal arquivado", () => {
    const arquivado: CanalDoChat = {
      ...canal("a1", "antigo"),
      arquivado_em: "2026-11-02T12:00:00Z",
    };
    const acoes = montar({ arquivados: [arquivado], verArquivados: true });
    expect(screen.getByRole("heading", { level: 2, name: "Arquivados" })).toBeTruthy();
    expect(
      screen.getByRole("button", { name: "Esconder arquivados" }).getAttribute("aria-expanded"),
    ).toBe("true");
    fireEvent.click(screen.getByRole("button", { name: "antigo" }));
    expect(acoes.onAbrirCanal).toHaveBeenCalledWith("a1");
  });
});
