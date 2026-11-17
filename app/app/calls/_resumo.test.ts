import { describe, expect, it } from "vitest";

import { duracaoEmMinutos, resumoDaSemana, TETO_DA_LISTA, type LigacaoDoResumo } from "./_resumo";

/** Quarta, 18/11/2026, 15h no fuso de quem roda. */
const AGORA = new Date(2026, 10, 18, 15, 0, 0);

function ligacao(diasAtras: number, extra: Partial<LigacaoDoResumo> = {}): LigacaoDoResumo {
  return {
    status: "completed",
    started_at: new Date(2026, 10, 18 - diasAtras, 10, 0, 0).toISOString(),
    duration_seconds: 120,
    handled_by: "ai",
    ligacao_ia: null,
    ...extra,
  };
}

describe("resumoDaSemana", () => {
  it("conta só os últimos sete dias e separa por dia, com hoje por último", () => {
    const r = resumoDaSemana([ligacao(0), ligacao(0), ligacao(6), ligacao(7), ligacao(30)], AGORA);

    expect(r.total).toBe(3);
    expect(r.porDia).toHaveLength(7);
    expect(r.porDia.map((d) => d.total)).toEqual([1, 0, 0, 0, 0, 0, 2]);
    expect(r.porDia[6]!.dia.getDate()).toBe(18);
  });

  it("o percentual de atendidas ignora as que ainda estão em curso", () => {
    const r = resumoDaSemana(
      [
        ligacao(0),
        ligacao(1, { status: "no_answer", duration_seconds: null }),
        ligacao(1, { status: "ringing", duration_seconds: null }),
      ],
      AGORA,
    );

    expect(r.encerradas).toBe(2);
    expect(r.atendidas).toBe(1);
    expect(r.percentualAtendidas).toBe(50);
  });

  it("o tempo médio é das atendidas; sem nenhuma, não inventa zero", () => {
    expect(
      resumoDaSemana(
        [ligacao(0, { duration_seconds: 60 }), ligacao(0, { duration_seconds: 180 })],
        AGORA,
      ).tempoMedioSegundos,
    ).toBe(120);

    const semAtendida = resumoDaSemana(
      [ligacao(0, { status: "failed", duration_seconds: null })],
      AGORA,
    );
    expect(semAtendida.tempoMedioSegundos).toBeNull();
    expect(resumoDaSemana([], AGORA).percentualAtendidas).toBeNull();
  });

  it("separa as da IA e faz a média da nota que ela deu", () => {
    const nota = (n: number): Partial<LigacaoDoResumo> => ({
      ligacao_ia: {
        motivo: "qualificar",
        resultado: null,
        resumo: null,
        motivo_da_recusa: null,
        avaliacao: { nota: n, ponto_forte: null, ponto_fraco: null },
      },
    });
    const r = resumoDaSemana(
      [ligacao(0, nota(8)), ligacao(1, nota(9)), ligacao(2, { handled_by: "human" })],
      AGORA,
    );

    expect(r.daIa).toBe(2);
    expect(r.notaMedia).toBe(8.5);
  });

  it("avisa quando a lista veio cheia e não alcança o começo da semana", () => {
    const cheia = Array.from({ length: TETO_DA_LISTA }, () => ligacao(1));
    expect(resumoDaSemana(cheia, AGORA).cortada).toBe(true);

    // Cheia, mas a mais antiga é de antes da semana: a semana está inteira.
    expect(resumoDaSemana([...cheia.slice(1), ligacao(20)], AGORA).cortada).toBe(false);
    expect(resumoDaSemana([ligacao(1)], AGORA).cortada).toBe(false);
  });
});

describe("duracaoEmMinutos", () => {
  it("escreve minutos e segundos, e traço quando não há duração", () => {
    expect(duracaoEmMinutos(192)).toBe("3:12");
    expect(duracaoEmMinutos(5)).toBe("0:05");
    expect(duracaoEmMinutos(null)).toBe("—");
  });
});
