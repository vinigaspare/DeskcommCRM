/**
 * Nautilus (Etapa 10): o ENCAIXE por toque na grade.
 *
 * Com `onEncaixarEm`, o bloco vazio que não é publicado, não está ocupado e não
 * passou abre a marcação no início da célula. Sem a prop, a grade continua
 * exatamente como era: só o publicado aceita clique. E com a grade travada por
 * falta de jornada (a rota recusaria) o encaixe não aparece.
 */
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import type { MotivoDaGradeTravada } from "@/lib/agenda/grade-interativa";

import { GradeDaAgenda } from "./GradeDaAgenda";

const FUSO = "America/Sao_Paulo";
const QUARTA_9H = new Date("2026-09-16T09:00:00-03:00");

function grade(opcoes: { onEncaixarEm?: (instante: string) => void; motivo?: MotivoDaGradeTravada | null; ocupado10h?: boolean }) {
  const onMarcarEm = vi.fn();
  render(
    <GradeDaAgenda
      visao="dia"
      ancora={QUARTA_9H}
      agora={QUARTA_9H}
      fuso={FUSO}
      pessoas={[]}
      agendamentos={
        opcoes.ocupado10h
          ? ([
              {
                id: "a1",
                comeca: "2026-09-16T10:00:00-03:00",
                termina: "2026-09-16T11:00:00-03:00",
                situacao: "confirmed",
              },
            ] as never)
          : []
      }
      interacao={{
        horariosPorDia: {},
        motivo: opcoes.motivo ?? "sem-vaga",
        duracaoMin: 30,
        onMarcarEm,
        onEncaixarEm: opcoes.onEncaixarEm,
      }}
    />,
  );
  return { onMarcarEm };
}

const bloco = (hora: string) => screen.getByTestId(`bloco-2026-09-16-${hora}`);

describe("encaixe por toque na grade", () => {
  it("bloco vazio e futuro abre a marcação no início da célula", () => {
    const onEncaixarEm = vi.fn();
    grade({ onEncaixarEm });
    expect(bloco("10:00")).not.toBeDisabled();
    fireEvent.click(bloco("10:00"));
    expect(onEncaixarEm).toHaveBeenCalledWith(new Date("2026-09-16T10:00:00-03:00").toISOString());
  });

  it("horário que já passou não aceita encaixe", () => {
    grade({ onEncaixarEm: vi.fn() });
    expect(bloco("08:00")).toBeDisabled();
  });

  it("horário ocupado não aceita encaixe", () => {
    grade({ onEncaixarEm: vi.fn(), ocupado10h: true });
    expect(bloco("10:00")).toBeDisabled();
  });

  it("sem jornada publicada (a rota recusaria) não há encaixe", () => {
    grade({ onEncaixarEm: vi.fn(), motivo: "sem-jornada" });
    expect(bloco("10:00")).toBeDisabled();
  });

  it("sem a prop a grade continua só com o publicado clicável", () => {
    grade({});
    expect(bloco("10:00")).toBeDisabled();
  });
});
