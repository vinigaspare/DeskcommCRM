// A COLUNA DO QUADRO DIZ O TOTAL DA ETAPA INTEIRA, NÃO O DA PÁGINA (migration 9976).
//
// O quadro vem por coluna: 50 cards de cada etapa, e o resto sob pedido. Com o
// cabeçalho somando os cards carregados, uma etapa de 5 mil negócios diria "50"
// e a soma de 50. O número e o valor vêm do banco (`coluna`), contados na etapa
// inteira com os filtros; o botão "Carregar mais" diz quantos faltam e pede a
// próxima página só daquela etapa. Sem `coluna`, a conta é a dos cards, como era
// (é a prova de que quem monta a coluna fora do quadro não muda nada).

import { fireEvent, render, screen } from "@testing-library/react";
import { DragDropContext } from "@hello-pangea/dnd";
import { describe, expect, it, vi } from "vitest";

vi.mock("@/hooks/i18n/useT", () => ({ useT: () => (s: string) => s }));
vi.mock("@/components/kanban/KanbanCard", () => ({
  KanbanCard: ({ lead }: { lead: { id: string } }) => <div data-testid={`cartao-${lead.id}`} />,
}));

import { StageColumn } from "@/components/kanban/StageColumn";
import type { ColunaDoQuadro } from "@/lib/kanban/quadro-por-etapa";
import type { Stage } from "@/lib/kanban/types";
import type { Lead } from "@/lib/types/leads";

const semNbsp = (s: string) => s.replace(/[  ]/g, " ");

const etapa = {
  id: "cccccccc-cccc-4ccc-8ccc-cccccccccccc",
  pipeline_id: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
  name: "Em negociação",
  position: 1,
  color: null,
  win_probability: 50,
} as unknown as Stage;

const lead = (id: string, value: number) =>
  ({
    id,
    stage_id: etapa.id,
    pipeline_id: etapa.pipeline_id,
    title: id,
    value_cents: value,
    currency: "BRL",
    status: "open",
    tags: [],
    position_in_stage: 1000,
    updated_at: "2026-11-24T12:00:00Z",
  }) as unknown as Lead;

const COLUNA: ColunaDoQuadro = {
  stage_id: etapa.id,
  total: 5012,
  carregados: 2,
  moedas: [
    { moeda: "BRL", soma_cents: 1_000_000_00, com_valor: 4000, ponderado_cents: 500_000_00 },
  ],
  primeira_posicao: 1000,
  ultima_posicao: 5_012_000,
};

function montar(props: Partial<Parameters<typeof StageColumn>[0]> = {}) {
  return render(
    <DragDropContext onDragEnd={() => {}}>
      <StageColumn
        stage={etapa}
        leads={[lead("a", 10_000), lead("b", 20_000)]}
        pipelineId={etapa.pipeline_id}
        {...props}
      />
    </DragDropContext>,
  );
}

describe("coluna do quadro por etapa", () => {
  it("⭐ o número e a soma do cabeçalho são da etapa inteira", () => {
    montar({ coluna: COLUNA, onCarregarMais: () => {} });

    expect(screen.getAllByText("5012").length).toBeGreaterThan(0);
    const texto = semNbsp(document.body.textContent ?? "");
    expect(texto).toContain("R$ 1.000.000");
    expect(texto).toContain("ponderado R$ 500.000");
    // A soma dos dois cards carregados (R$ 300) não é o total.
    expect(texto).not.toContain("R$ 300");
  });

  it("⭐ Carregar mais diz quantos faltam e pede a próxima página desta etapa", () => {
    const onCarregarMais = vi.fn();
    montar({ coluna: COLUNA, onCarregarMais });

    const botao = screen.getByTestId(`carregar-mais-${etapa.id}`);
    expect(semNbsp(botao.textContent ?? "")).toContain("faltam 5.010");
    fireEvent.click(botao);
    expect(onCarregarMais).toHaveBeenCalledWith(etapa.id);
  });

  it("com a coluna inteira na tela, não há botão", () => {
    montar({ coluna: { ...COLUNA, total: 2, carregados: 2 }, onCarregarMais: () => {} });
    expect(screen.queryByTestId(`carregar-mais-${etapa.id}`)).toBeNull();
  });

  it("carregando, o botão espera", () => {
    montar({ coluna: COLUNA, onCarregarMais: () => {}, carregandoMais: true });
    expect(screen.getByTestId(`carregar-mais-${etapa.id}`)).toBeDisabled();
  });

  it("CONTROLE: sem `coluna`, a conta é a dos cards (o comportamento de antes)", () => {
    montar();
    expect(semNbsp(document.body.textContent ?? "")).toContain("R$ 300");
    expect(screen.queryByTestId(`carregar-mais-${etapa.id}`)).toBeNull();
  });
});
