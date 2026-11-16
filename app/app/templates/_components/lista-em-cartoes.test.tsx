/**
 * A BIBLIOTECA EM CARTÕES (base E, Etapa 3): o que o cartão mostra, e o que o
 * filtro por grupo e o recorte fazem com as seções.
 *
 * O que NÃO mudou com o desenho (seções na ordem dos grupos, "Sem grupo" no
 * fim, um droppable por seção, a lista plana de quem não usa grupo) continua
 * preso em `tests/unit/grupos-sem-grupo-e-a-lista-de-hoje.test.tsx`.
 */
import { fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { ListaDeRespostas } from "./ListaDeRespostas";
import type { GrupoDeRespostas, MessageTemplate } from "@/hooks/inbox/useMessageTemplates";

const AUDIO = { storage_path: "org/templates/5/a.ogg", media_mime: "audio/ogg", media_size_bytes: 10 };
const IMAGEM = { storage_path: "org/templates/5/b.png", media_mime: "image/png", media_size_bytes: 10 };

const TEMPLATES = [
  { id: "1", title: "Boas-vindas", body: "Oi {{primeiro_nome}}", shortcut: "oi", owner_user_id: "u1", grupo_id: "g-inicio" },
  { id: "2", title: "Tabela", body: "Segue a tabela", shortcut: "/preco", owner_user_id: null, grupo_id: "g-precos" },
  { id: "3", title: "Do colega", body: "Segredo", shortcut: null, owner_user_id: "u2", grupo_id: "g-precos" },
  // O áudio vem ANTES da imagem na lista gravada: a miniatura é a posição 1.
  { id: "5", title: "Áudio e foto", body: "", shortcut: null, owner_user_id: null, grupo_id: null, midias: [AUDIO, IMAGEM] },
] as unknown as MessageTemplate[];

const GRUPOS: GrupoDeRespostas[] = [
  { id: "g-inicio", name: "Atendimento inicial", ordem: 1000 },
  { id: "g-precos", name: "Preços", ordem: 2000 },
  { id: "g-vazio", name: "Agenda", ordem: 3000 },
];

/** A régua da tela para um manager `u1`: o próprio pessoal e o da equipe. */
const podeMover = (template: MessageTemplate) =>
  template.owner_user_id === "u1" || template.owner_user_id === null;

function lista(props: Partial<Parameters<typeof ListaDeRespostas>[0]> = {}) {
  return render(
    <ListaDeRespostas
      templates={TEMPLATES}
      grupos={GRUPOS}
      podeMover={podeMover}
      onEditar={() => {}}
      onExcluir={() => {}}
      aoSoltar={() => {}}
      {...props}
    />,
  );
}

const cartao = (titulo: string) => screen.getByText(titulo).closest("li") as HTMLElement;
const secoes = (container: HTMLElement) =>
  [...container.querySelectorAll('[data-testid="secao-de-respostas"]')].map((secao) =>
    secao.getAttribute("data-secao"),
  );

describe("o cartão da resposta", () => {
  it("mostra o atalho com UMA barra, tenha ele sido gravado com barra ou não", () => {
    lista();
    expect(within(cartao("Boas-vindas")).getByText("/oi")).toBeInTheDocument();
    expect(within(cartao("Tabela")).getByText("/preco")).toBeInTheDocument();
    // Sem atalho, sem pílula: nada de "/" solto.
    expect(within(cartao("Do colega")).queryByText(/^\//)).toBeNull();
  });

  it("o selo diz de quem é: Equipe ou Pessoal", () => {
    lista();
    expect(within(cartao("Tabela")).getByText("Equipe")).toBeInTheDocument();
    expect(within(cartao("Boas-vindas")).getByText("Pessoal")).toBeInTheDocument();
  });

  it("a miniatura é a primeira IMAGEM, pela posição dela na lista gravada", () => {
    lista();
    const miniatura = within(cartao("Áudio e foto")).getByRole("img");
    expect(miniatura).toHaveAttribute("src", "/api/v1/message-templates/5/midias/1");
    // Resposta só de texto não tem miniatura.
    expect(within(cartao("Tabela")).queryByRole("img")).toBeNull();
  });

  it("clicar no cartão abre a edição; quem não pode editar não tem botão nenhum", () => {
    const onEditar = vi.fn();
    lista({ onEditar });
    fireEvent.click(within(cartao("Tabela")).getByRole("button", { name: "Editar resposta rápida" }));
    expect(onEditar).toHaveBeenCalledWith(TEMPLATES[1]);

    const alheio = cartao("Do colega");
    expect(within(alheio).queryByRole("button", { name: "Editar resposta rápida" })).toBeNull();
    expect(within(alheio).queryByRole("button", { name: "Excluir resposta rápida" })).toBeNull();
    expect(within(alheio).queryByLabelText("Arrastar para reordenar")).toBeNull();
  });
});

describe("o filtro por grupo e o recorte", () => {
  it("`soASecao` mostra só aquela seção, inteira", () => {
    const { container } = lista({ soASecao: "grupo:g-precos" });
    expect(secoes(container)).toEqual(["grupo:g-precos"]);
    expect(screen.getByText("Tabela")).toBeInTheDocument();
    expect(screen.getByText("Do colega")).toBeInTheDocument();
    expect(screen.queryByText("Boas-vindas")).toBeNull();
    // A seção inteira está na tela: o arrasto continua valendo dentro dela.
    expect(within(cartao("Tabela")).getByLabelText("Arrastar para reordenar")).toBeInTheDocument();
  });

  it("o grupo vazio escolhido no filtro aparece, com a frase de vazio", () => {
    const { container } = lista({ soASecao: "grupo:g-vazio" });
    expect(secoes(container)).toEqual(["grupo:g-vazio"]);
    expect(screen.getByText("Nenhuma resposta neste grupo.")).toBeInTheDocument();
  });

  it("no recorte a seção que ficou vazia some, e nada é arrastável", () => {
    const soAsDeU1 = TEMPLATES.filter((template) => template.owner_user_id === "u1");
    const { container } = lista({ templates: soAsDeU1, recorte: true });
    expect(secoes(container)).toEqual(["grupo:g-inicio"]);
    expect(screen.queryByText("Nenhuma resposta neste grupo.")).toBeNull();
    expect(screen.queryByLabelText("Arrastar para reordenar")).toBeNull();
    // Editar e excluir não dependem do arrasto.
    expect(within(cartao("Boas-vindas")).getByRole("button", { name: "Editar resposta rápida" })).toBeInTheDocument();
  });

  it("subir e descer o grupo leem a ordem INTEIRA, mesmo com uma seção só na tela", () => {
    lista({ soASecao: "grupo:g-inicio", podeGerirGrupos: true });
    // "Atendimento inicial" é o primeiro grupo: não sobe, mas desce.
    expect(screen.getByLabelText("Mover grupo para cima")).toBeDisabled();
    expect(screen.getByLabelText("Mover grupo para baixo")).toBeEnabled();
  });
});
