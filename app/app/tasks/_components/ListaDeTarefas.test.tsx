import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import type { Tarefa } from "@/lib/tarefas/tipos";

import { diasDeAtraso, ListaDeTarefas } from "./ListaDeTarefas";

vi.mock("@/hooks/i18n/useT", () => ({ useT: () => (texto: string) => texto }));
vi.mock("@/hooks/i18n/useLocaleDeData", () => ({ useTagDeIdioma: () => "pt-BR" }));
vi.mock("@/hooks/auth/AuthProvider", () => ({ useUser: () => ({ id: "u-eu" }) }));
vi.mock("@/hooks/inbox/useAssignableMembers", () => ({
  useAssignableMembers: () => ({ data: [{ user_id: "u-ana", full_name: "Ana", role: "agent" }] }),
}));

const UM_DIA_MS = 86_400_000;

function tarefa(extra: Partial<Tarefa>): Tarefa {
  return {
    id: "t1",
    organization_id: "org",
    title: "Ligar de volta",
    description: null,
    due_date: null,
    priority: "medium",
    status: "pending",
    lead_id: null,
    contact_id: null,
    demanda_id: null,
    assigned_to: null,
    created_by: null,
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
    ...extra,
  };
}

const nada = async () => undefined;

function montar(tarefas: Tarefa[], desenho?: "painel" | "tela") {
  return render(
    <ListaDeTarefas
      tarefas={tarefas}
      podeEditar
      aoAlternarConcluida={nada}
      aoEditar={() => undefined}
      aoApagar={nada}
      desenho={desenho}
    />,
  );
}

describe("diasDeAtraso", () => {
  const AGORA = new Date(2026, 10, 18, 15, 0, 0);

  it("conta dias de calendário, não blocos de 24h", () => {
    // Venceu ontem às 23h: 16 horas atrás, e mesmo assim é "1 dia".
    expect(diasDeAtraso(new Date(2026, 10, 17, 23, 0, 0).toISOString(), AGORA)).toBe(1);
    expect(diasDeAtraso(new Date(2026, 10, 16, 9, 0, 0).toISOString(), AGORA)).toBe(2);
  });

  it("vencida hoje mais cedo é zero dia; prazo no futuro nunca fica negativo", () => {
    expect(diasDeAtraso(new Date(2026, 10, 18, 9, 0, 0).toISOString(), AGORA)).toBe(0);
    expect(diasDeAtraso(new Date(2026, 10, 20, 9, 0, 0).toISOString(), AGORA)).toBe(0);
  });
});

describe("ListaDeTarefas", () => {
  it("o grupo diz quantas tarefas tem, e a atrasada diz há quantos dias", () => {
    const anteontem = new Date(Date.now() - 2 * UM_DIA_MS).toISOString();
    montar(
      [
        tarefa({ id: "a", title: "Mandar orçamento", due_date: anteontem }),
        tarefa({ id: "b", title: "Sem data" }),
      ],
      "tela",
    );

    const grupo = screen.getByRole("heading", { name: /Atrasadas/ });
    expect(grupo.textContent).toContain("1");
    // Na faixa "Atrasadas" o grupo já diz o estado; a linha diz há quanto tempo.
    expect(screen.getAllByText("há 2 dias").length).toBeGreaterThan(0);
    expect(screen.getByRole("heading", { name: /Sem prazo/ })).toBeTruthy();
  });

  it("a linha mantém a classe `group` (as specs acham a tarefa por ela), o negócio e o responsável", () => {
    montar(
      [tarefa({ assigned_to: "u-ana", lead: { id: "l1", title: "Implante da Carla" } })],
      "tela",
    );

    const linha = screen.getByText("Ligar de volta").closest("div.group");
    expect(linha).not.toBeNull();
    expect(screen.getByRole("link", { name: /Implante da Carla/ }).getAttribute("href")).toBe(
      "/app/leads/l1",
    );
    expect(screen.getByText("Ana")).toBeTruthy();
    expect(screen.getByRole("checkbox", { name: "Marcar como concluída" })).toBeTruthy();
  });

  it("prioridade média é o padrão e não ganha selo; as outras ganham", () => {
    montar([
      tarefa({ id: "a", title: "Normal" }),
      tarefa({ id: "b", title: "Corre", priority: "urgent" }),
    ]);

    expect(screen.queryByText("Média")).toBeNull();
    expect(screen.getByText("Urgente")).toBeTruthy();
  });

  it("só o desenho de tela mede a própria largura; no painel a lista não vira cartão", () => {
    const tela = montar([tarefa({})], "tela");
    expect(tela.container.querySelector(".\\@container")).not.toBeNull();
    tela.unmount();

    const painel = montar([tarefa({})]);
    expect(painel.container.querySelector(".\\@container")).toBeNull();
  });
});
