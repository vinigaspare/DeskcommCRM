import { describe, expect, it } from "vitest";

import { hojeEstaNaVisao, numerosDoPeriodo } from "./numeros-do-periodo";
import type { Agendamento } from "./tipos";

const FUSO = "America/Sao_Paulo";
const HOJE = "2026-11-16";

function compromisso(parcial: Partial<Agendamento> & { id: string; comeca: string }): Agendamento {
  return {
    titulo: "Avaliação",
    responsavelId: "ana",
    termina: parcial.comeca,
    origem: "ui",
    situacao: "confirmed",
    ...parcial,
  };
}

describe("números do topo da agenda", () => {
  it("conta só o que está de pé e é da equipe", () => {
    const numeros = numerosDoPeriodo(
      [
        compromisso({ id: "a", comeca: "2026-11-16T12:00:00.000Z" }),
        compromisso({ id: "b", comeca: "2026-11-16T13:00:00.000Z", situacao: "pending" }),
        compromisso({ id: "c", comeca: "2026-11-17T13:00:00.000Z", situacao: "no_show" }),
        compromisso({ id: "d", comeca: "2026-11-16T14:00:00.000Z", situacao: "cancelled" }),
        compromisso({ id: "e", comeca: "2026-11-16T15:00:00.000Z", origem: "google_sync" }),
      ],
      HOJE,
      FUSO,
    );
    expect(numeros).toEqual({ marcados: 3, deHoje: 2, aConfirmar: 1, faltas: 1 });
  });

  it("o dia de hoje é o da organização, não o do instante em UTC", () => {
    // 01:30 UTC do dia 17 ainda é 22:30 do dia 16 em São Paulo.
    const numeros = numerosDoPeriodo(
      [compromisso({ id: "a", comeca: "2026-11-17T01:30:00.000Z" })],
      HOJE,
      FUSO,
    );
    expect(numeros.deHoje).toBe(1);
  });

  it("sem compromisso carregado, tudo é zero", () => {
    expect(numerosDoPeriodo([], HOJE, FUSO)).toEqual({
      marcados: 0,
      deHoje: 0,
      aConfirmar: 0,
      faltas: 0,
    });
  });
});

describe("o dia de hoje está no período da grade", () => {
  const ancora = (iso: string) => new Date(`${iso}T12:00:00`);

  it("dia: só quando a grade mostra o próprio dia", () => {
    expect(hojeEstaNaVisao("dia", ancora("2026-11-16"), HOJE)).toBe(true);
    expect(hojeEstaNaVisao("dia", ancora("2026-11-17"), HOJE)).toBe(false);
  });

  it("semana: de domingo a sábado da âncora", () => {
    // 16/11/2026 é segunda: a semana vai de 15 a 21.
    expect(hojeEstaNaVisao("semana", ancora("2026-11-21"), HOJE)).toBe(true);
    expect(hojeEstaNaVisao("semana", ancora("2026-11-22"), HOJE)).toBe(false);
    expect(hojeEstaNaVisao("semana", ancora("2026-11-14"), HOJE)).toBe(false);
  });

  it("mês: o mês da âncora", () => {
    expect(hojeEstaNaVisao("mes", ancora("2026-11-30"), HOJE)).toBe(true);
    expect(hojeEstaNaVisao("mes", ancora("2026-12-01"), HOJE)).toBe(false);
  });
});
