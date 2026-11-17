// BASE E (Etapa 4): o que a coluna do quadro ganhou no desenho novo.
//
// 1. "Adicionar" no pé da coluna abre o diálogo de novo negócio JÁ nesta etapa.
//    Sem a prop o botão não existe: botão sem destino é controle decorativo.
// 2. A cor da etapa virou a barra no alto do cabeçalho preso. A borda de cima é
//    do CABEÇALHO (#3030), e é ela que `quadro-do-funil-colunas.spec.ts` mede.

import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { DragDropContext } from "@hello-pangea/dnd";
import { describe, expect, it, vi } from "vitest";

vi.mock("@/hooks/i18n/useT", () => ({ useT: () => (s: string) => s }));
vi.mock("@/components/kanban/KanbanCard", () => ({ KanbanCard: () => null }));

import { StageColumn } from "@/components/kanban/StageColumn";
import type { Stage } from "@/lib/kanban/types";

const etapa = (cor: string | null) =>
  ({
    id: "cccccccc-cccc-4ccc-8ccc-cccccccccccc",
    pipeline_id: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
    name: "Proposta",
    position: 1,
    color: cor,
  }) as unknown as Stage;

function montar(stage: Stage, onAdicionar?: (id: string) => void) {
  return render(
    <DragDropContext onDragEnd={() => {}}>
      <StageColumn
        stage={stage}
        leads={[]}
        pipelineId={stage.pipeline_id}
        onAdicionar={onAdicionar}
      />
    </DragDropContext>,
  );
}

describe("coluna do quadro na base E", () => {
  it("«Adicionar» avisa a etapa da própria coluna", async () => {
    const onAdicionar = vi.fn();
    montar(etapa(null), onAdicionar);

    await userEvent.click(screen.getByRole("button", { name: "Adicionar negócio em Proposta" }));

    expect(onAdicionar).toHaveBeenCalledExactlyOnceWith("cccccccc-cccc-4ccc-8ccc-cccccccccccc");
  });

  it("sem destino para o clique, o botão não existe", () => {
    montar(etapa(null));
    expect(screen.queryByRole("button", { name: /Adicionar negócio em/ })).toBeNull();
  });

  it("a cor da etapa é a barra de cima do cabeçalho preso", () => {
    const { container } = montar(etapa("rgb(10, 132, 255)"));
    const cabecalho = container.querySelector<HTMLElement>("[data-cabecalho-da-etapa]")!;

    expect(cabecalho.style.borderTopColor).toBe("rgb(10, 132, 255)");
    expect(cabecalho.className).toContain("border-t-[3px]");
  });

  it("etapa sem cor fica com a barra no cinza da borda, nunca sem barra", () => {
    const { container } = montar(etapa(null));
    const cabecalho = container.querySelector<HTMLElement>("[data-cabecalho-da-etapa]")!;

    expect(cabecalho.style.borderTopColor).toBe("");
    expect(cabecalho.className).toContain("border-t-border-strong");
  });
});
