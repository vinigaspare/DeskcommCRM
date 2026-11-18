import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * A tela inteira do chat da equipe, com a rede trocada por dados fixos. O que
 * este arquivo prova é a arrumação: quem aparece em cada largura (pelas classes,
 * já que o jsdom não mede tela), o que subiu para o cabeçalho da casca e os
 * estados de carregando, vazio e erro. O comportamento de cada peça tem teste
 * próprio ao lado.
 */

const estado = vi.hoisted(() => ({
  busca: "",
  replace: vi.fn(),
  lista: {} as Record<string, unknown>,
  pagina: {} as Record<string, unknown>,
  fio: {} as Record<string, unknown>,
  marcarLido: vi.fn(),
  arquivar: vi.fn(),
}));

vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace: estado.replace }),
  usePathname: () => "/app/equipe",
  useSearchParams: () => new URLSearchParams(estado.busca),
}));
vi.mock("@/hooks/auth/AuthProvider", () => ({ useUser: () => ({ id: "u-eu" }) }));
vi.mock("@/hooks/inbox/useAssignableMembers", () => ({
  useAssignableMembers: () => ({
    isLoading: false,
    data: [
      { user_id: "u-eu", role: "manager", full_name: "Eu Mesmo" },
      { user_id: "u-ana", role: "agent", full_name: "Ana" },
      { user_id: "u-lucas", role: "agent", full_name: "Lucas" },
      { user_id: "u-bia", role: "agent", full_name: "Bia" },
    ],
  }),
}));
vi.mock("@/hooks/team/useAttendants", () => ({
  useAttendants: () => ({ data: { data: [{ user_id: "u-ana", present: true }] } }),
}));
vi.mock("@/hooks/chat-da-equipe/useChatDaEquipe", () => {
  const parada = { mutate: vi.fn(), mutateAsync: vi.fn(async () => undefined), isPending: false };
  return {
    buscarMensagensAnteriores: vi.fn(),
    useCanaisDoChat: () => estado.lista,
    useMensagensDoCanal: () => estado.pagina,
    useFioDaMensagem: () => estado.fio,
    useAcoesDoChat: () => ({
      criarCanal: parada,
      arquivarCanal: { ...parada, mutate: estado.arquivar },
      abrirDireta: parada,
      enviar: parada,
      enviarComAnexos: parada,
      editar: parada,
      apagar: parada,
      marcarLido: { ...parada, mutate: estado.marcarLido },
    }),
  };
});

import { ChatDaEquipeClient } from "./_client";

const canal = (id: string, nome: string | null, extra: Record<string, unknown> = {}) => ({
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

const mensagem = (id: string, extra: Record<string, unknown> = {}) => ({
  id,
  canal_id: "c1",
  resposta_a: null,
  autor_id: "u-ana",
  autor_nome: "Ana",
  corpo: "Bom dia!",
  mencionados: [],
  created_at: "2026-11-16T12:02:00Z",
  respostas: 0,
  ultima_resposta_em: null,
  ...extra,
});

/** As classes como lista: `md:overflow-hidden` não pode passar por `hidden`. */
const classes = (el: HTMLElement) => el.className.split(/\s+/);

/** Desmonta a tela anterior antes de montar outra no mesmo caso. */
function limpar() {
  cleanup();
  document.body.innerHTML = "";
}

function montar() {
  // O lugar que a casca reserva no cabeçalho para o botão da tela.
  const slot = document.createElement("div");
  slot.setAttribute("data-cabecalho-direita", "");
  document.body.appendChild(slot);
  const tela = render(<ChatDaEquipeClient />);
  return { slot, raiz: tela.container.firstElementChild as HTMLElement };
}

beforeEach(() => {
  limpar();
  estado.busca = "";
  estado.replace.mockClear();
  estado.marcarLido.mockClear();
  estado.arquivar.mockClear();
  const geral = canal("c1", "geral", { descricao: "Recados do dia" });
  estado.lista = {
    isLoading: false,
    isError: false,
    refetch: vi.fn(),
    data: {
      canais: [geral, canal("c2", "recepcao", { nao_lidas: 3 })],
      arquivados: [],
      total: 3,
      gerencia: true,
    },
  };
  estado.pagina = {
    isLoading: false,
    isError: false,
    refetch: vi.fn(),
    data: {
      canal: geral,
      tem_mais: false,
      mensagens: [
        mensagem("m1"),
        mensagem("m2", { respostas: 2, ultima_resposta_em: "2026-11-16T12:20:00Z" }),
      ],
    },
  };
  estado.fio = { isLoading: false, isError: false, data: undefined };
});

describe("chat da equipe: a tela na base E", () => {
  it("não escreve título de tela: o da casca é o único", () => {
    montar();
    expect(document.querySelector("h1")).toBeNull();
  });

  it("a altura desconta as faixas, o cabeçalho da área e a reserva do rodapé", () => {
    const { raiz } = montar();
    const conta = raiz.className.match(/h-\[calc\(100dvh[^\s]*\]/)?.[0] ?? "";
    expect(conta).toContain("var(--faixas-de-cima,0px)");
    expect(conta).toContain("var(--abas-do-grupo,0px)");
    expect(conta).toContain("3.5rem");
    expect(conta).toContain("max(var(--space-6),var(--rodape-ocupado,0px))");
  });

  it("o botão Novo canal sobe para o cabeçalho da casca e abre o formulário", async () => {
    const { slot } = montar();
    const botao = await within(slot).findByRole("button", { name: "Novo canal" });
    fireEvent.click(botao);
    expect(screen.getByRole("dialog", { name: "Novo canal" })).toBeTruthy();
  });

  it("canal aberto: título, descrição no computador, pessoas no celular e fotos empilhadas", () => {
    const { raiz } = montar();
    expect(screen.getByTestId("titulo-da-conversa").textContent).toBe("# geral");
    const conversa = screen.getByRole("region", { name: "# geral" });
    const descricao = within(conversa).getByText("Recados do dia");
    expect(descricao.className).toContain("max-md:hidden");
    const pessoas = within(conversa).getByText("4 pessoas");
    expect(pessoas.className).toContain("md:hidden");
    const fotos = within(conversa).getByTestId("pessoas-do-canal");
    expect(within(fotos).getAllByTestId("foto-da-pessoa")).toHaveLength(3);
    expect(fotos.textContent).toContain("+1");
    expect(within(conversa).getAllByTestId("mensagem-do-chat")).toHaveLength(2);
    expect(within(conversa).getByTestId("campo-do-chat")).toBeTruthy();
    // Dois cartões lado a lado, com respiro entre eles.
    expect(raiz.className).toContain("gap-4");
  });

  it("sem canal no endereço o celular vê a lista; com canal, vê a conversa", () => {
    const primeira = montar();
    const lista = () => screen.getByRole("complementary", { name: "Canais e mensagens diretas" });
    const conversa = () => screen.getByRole("region", { name: "# geral" });
    expect(classes(lista())).toContain("flex");
    expect(classes(lista())).not.toContain("hidden");
    expect(classes(conversa())).toEqual(expect.arrayContaining(["hidden", "md:flex"]));
    expect(primeira.raiz).toBeTruthy();

    limpar();
    estado.busca = "canal=c1";
    montar();
    expect(classes(lista())).toEqual(expect.arrayContaining(["hidden", "md:flex"]));
    expect(classes(conversa())).toContain("flex");
    expect(classes(conversa())).not.toContain("hidden");
    fireEvent.click(screen.getByRole("button", { name: "Voltar aos canais" }));
    expect(estado.replace).toHaveBeenCalledWith("/app/equipe", { scroll: false });
  });

  it("abrir um canal da lista grava o canal no endereço", () => {
    montar();
    fireEvent.click(screen.getAllByTestId("canal-do-chat")[1]!);
    expect(estado.replace).toHaveBeenCalledWith("/app/equipe?canal=c2", { scroll: false });
  });

  it("ler é ver: o canal aberto é marcado como lido", () => {
    montar();
    expect(estado.marcarLido).toHaveBeenCalledWith("c1");
  });

  it("o resumo do fio leva ao fio, e o fio aberto toma o lugar da conversa abaixo de tela bem larga", () => {
    montar();
    fireEvent.click(screen.getByTestId("resumo-do-fio"));
    expect(estado.replace).toHaveBeenCalledWith("/app/equipe?canal=c1&fio=m2", { scroll: false });

    limpar();
    estado.busca = "canal=c1&fio=m2";
    estado.fio = {
      isLoading: false,
      isError: false,
      data: {
        mensagem: mensagem("m2"),
        respostas: [mensagem("r1", { resposta_a: "m2", corpo: "Confirmo agora." })],
      },
    };
    montar();
    expect(classes(screen.getByRole("region", { name: "# geral" }))).toEqual(
      expect.arrayContaining(["hidden", "2xl:flex"]),
    );
    const fio = screen.getByRole("complementary", { name: "Conversa em fio" });
    expect(within(fio).getAllByTestId("mensagem-do-chat")).toHaveLength(2);
    expect(within(fio).getByText("1 resposta")).toBeTruthy();
    fireEvent.click(within(fio).getByRole("button", { name: "Fechar o fio" }));
    expect(estado.replace).toHaveBeenLastCalledWith("/app/equipe?canal=c1", { scroll: false });
  });

  it("quem gerencia arquiva o canal pelo cabeçalho, com o mesmo nome de antes", () => {
    montar();
    fireEvent.click(screen.getByRole("button", { name: "Arquivar" }));
    expect(estado.arquivar).toHaveBeenCalledWith(
      { canalId: "c1", arquivado: true },
      expect.anything(),
    );
  });

  it("canal arquivado avisa, oferece desarquivar e desliga a caixa de escrever", () => {
    const arquivado = canal("c1", "geral", { arquivado_em: "2026-11-10T12:00:00Z" });
    estado.pagina = {
      ...estado.pagina,
      data: { canal: arquivado, tem_mais: false, mensagens: [] },
    };
    montar();
    expect(screen.getByText(/Este canal está arquivado/)).toBeTruthy();
    expect(screen.getByRole("button", { name: "Desarquivar" })).toBeTruthy();
    expect((screen.getByTestId("campo-do-chat") as HTMLTextAreaElement).disabled).toBe(true);
    expect(estado.marcarLido).not.toHaveBeenCalled();
  });

  it("conversa sem mensagem diz o que fazer", () => {
    estado.pagina = {
      ...estado.pagina,
      data: { canal: canal("c1", "geral"), tem_mais: false, mensagens: [] },
    };
    montar();
    expect(
      screen.getByText("Nada por aqui ainda. Escreva a primeira mensagem do canal."),
    ).toBeTruthy();
  });

  it("carregando a conversa desenha esqueleto, sem o aviso de vazio", () => {
    estado.pagina = { isLoading: true, isError: false, refetch: vi.fn(), data: undefined };
    montar();
    const conversa = screen.getByRole("region", { name: "# geral" });
    expect(conversa.querySelectorAll("[aria-busy] .ds-esqueleto").length).toBeGreaterThan(0);
    expect(screen.queryByText(/Nada por aqui ainda/)).toBeNull();
  });

  it("erro ao buscar a conversa oferece tentar de novo; erro com a conversa na tela não a troca", () => {
    const refetch = vi.fn();
    estado.pagina = { isLoading: false, isError: true, refetch, data: undefined };
    montar();
    const conversa = screen.getByRole("region", { name: "# geral" });
    fireEvent.click(within(conversa).getByRole("button", { name: "Tentar de novo" }));
    expect(refetch).toHaveBeenCalledTimes(1);

    limpar();
    estado.pagina = {
      isLoading: false,
      isError: true,
      refetch,
      data: { canal: canal("c1", "geral"), tem_mais: false, mensagens: [mensagem("m1")] },
    };
    montar();
    expect(screen.getAllByTestId("mensagem-do-chat")).toHaveLength(1);
    expect(screen.queryByRole("button", { name: "Tentar de novo" })).toBeNull();
  });

  it("sem canal nenhum, a conversa pede para escolher um", () => {
    estado.lista = {
      ...estado.lista,
      data: { canais: [], arquivados: [], total: 0, gerencia: false },
    };
    estado.pagina = { isLoading: false, isError: false, refetch: vi.fn(), data: undefined };
    montar();
    expect(screen.getByText("Escolha um canal ou um colega para conversar.")).toBeTruthy();
    expect(screen.queryByTestId("campo-do-chat")).toBeNull();
  });

  it("a conversa direta mostra a pessoa, a presença dela e não mostra arquivar", () => {
    const direta = canal("d1", null, {
      tipo: "direta",
      pessoa_a: "u-ana",
      pessoa_b: "u-eu",
      com: "u-ana",
    });
    estado.busca = "canal=d1";
    estado.lista = {
      ...estado.lista,
      data: { canais: [canal("c1", "geral"), direta], arquivados: [], total: 2, gerencia: true },
    };
    estado.pagina = { ...estado.pagina, data: { canal: direta, tem_mais: false, mensagens: [] } };
    montar();
    expect(screen.getByTestId("titulo-da-conversa").textContent).toBe("Ana");
    const conversa = screen.getByRole("region", { name: "Ana" });
    expect(within(conversa).getByText("Conversa direta, só vocês dois veem.")).toBeTruthy();
    expect(conversa.querySelector("header [data-presenca]")?.getAttribute("data-presenca")).toBe(
      "online",
    );
    expect(within(conversa).queryByTestId("pessoas-do-canal")).toBeNull();
    expect(screen.queryByRole("button", { name: "Arquivar" })).toBeNull();
    expect(screen.getByTestId("campo-do-chat").getAttribute("placeholder")).toBe(
      "Mensagem para Ana",
    );
  });
});
