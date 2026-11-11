import { describe, expect, it } from "vitest";

import { configDaLigacaoIa, JANELA_PADRAO, ligacaoIaSchema } from "./config";
import { dentroDoHorario, proximoHorarioPermitido } from "./horario";

const SP = "America/Sao_Paulo";
/** Hora de parede de São Paulo (UTC-3, sem horário de verão) como instante. */
const sp = (iso: string) => new Date(`${iso}-03:00`);

describe("horário de ligação da IA (padrão do Ivanio)", () => {
  it("abre às 8h30, fecha na pausa das 11h às 14h e às 17h", () => {
    // 03/11/2026 é terça-feira.
    expect(dentroDoHorario(sp("2026-11-03T08:29"), SP, JANELA_PADRAO)).toBe(false);
    expect(dentroDoHorario(sp("2026-11-03T08:30"), SP, JANELA_PADRAO)).toBe(true);
    expect(dentroDoHorario(sp("2026-11-03T10:59"), SP, JANELA_PADRAO)).toBe(true);
    expect(dentroDoHorario(sp("2026-11-03T11:00"), SP, JANELA_PADRAO)).toBe(false);
    expect(dentroDoHorario(sp("2026-11-03T13:59"), SP, JANELA_PADRAO)).toBe(false);
    expect(dentroDoHorario(sp("2026-11-03T14:00"), SP, JANELA_PADRAO)).toBe(true);
    expect(dentroDoHorario(sp("2026-11-03T16:59"), SP, JANELA_PADRAO)).toBe(true);
    expect(dentroDoHorario(sp("2026-11-03T17:00"), SP, JANELA_PADRAO)).toBe(false);
  });

  it("não liga no fim de semana", () => {
    // 07/11/2026 é sábado.
    expect(dentroDoHorario(sp("2026-11-07T10:00"), SP, JANELA_PADRAO)).toBe(false);
  });

  it("na pausa, a próxima abertura é às 14h do mesmo dia", () => {
    expect(proximoHorarioPermitido(sp("2026-11-03T12:15"), SP, JANELA_PADRAO)?.toISOString()).toBe(
      sp("2026-11-03T14:00").toISOString(),
    );
  });

  it("depois das 17h de sexta, a próxima abertura é segunda às 8h30", () => {
    expect(proximoHorarioPermitido(sp("2026-11-06T18:00"), SP, JANELA_PADRAO)?.toISOString()).toBe(
      sp("2026-11-09T08:30").toISOString(),
    );
  });

  it("dentro do horário devolve o próprio instante", () => {
    const agora = sp("2026-11-03T09:10");
    expect(proximoHorarioPermitido(agora, SP, JANELA_PADRAO)).toBe(agora);
  });

  it("janela sem dia nenhum nunca abre", () => {
    expect(proximoHorarioPermitido(sp("2026-11-03T09:10"), SP, { ...JANELA_PADRAO, dias: [] })).toBeNull();
  });
});

describe("configuração da ligação da IA", () => {
  it("sem nada salvo, vale o padrão aceito em 03/11/2026", () => {
    expect(configDaLigacaoIa({})).toEqual({
      janela: JANELA_PADRAO,
      max_por_dia: 1,
      na_recuperacao: false,
      pausa_por_resultado: { sem_interesse: 30, numero_errado: 365 },
    });
  });

  it("valor estragado vira o padrão, em vez de derrubar quem lê", () => {
    expect(configDaLigacaoIa({ ligacao_ia: { janela: { inicio: "18:00", fim: "08:00", dias: [1], pausas: [] } } }).janela).toEqual(
      JANELA_PADRAO,
    );
  });

  it("recusa fim antes do início e hora fora do formato", () => {
    expect(ligacaoIaSchema.safeParse({ janela: { dias: [1], inicio: "17:00", fim: "08:30", pausas: [] } }).success).toBe(false);
    expect(ligacaoIaSchema.safeParse({ janela: { dias: [1], inicio: "8h", fim: "17:00", pausas: [] } }).success).toBe(false);
  });
});
