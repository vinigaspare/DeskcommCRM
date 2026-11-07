import { describe, expect, it } from "vitest";

import { CONFIG_PADRAO, foraDoHorarioEntradaSchema, lerConfigForaDoHorario } from "./config";
import { estaAberto, periodoFechado } from "./regra";

const SP = "America/Sao_Paulo";
const COMERCIAL = { inicio: "08:00", fim: "18:00" };
const SABADO = { inicio: "09:00", fim: "13:00" };
// 0 = domingo: fechado; seg a sex comercial; sábado meio período.
const DIAS = [null, COMERCIAL, COMERCIAL, COMERCIAL, COMERCIAL, COMERCIAL, SABADO];
// 2026-11-04 é uma quarta-feira.
const em = (iso: string) => new Date(iso);

describe("estaAberto", () => {
  it("abre na hora de abrir e fecha na hora de fechar, no fuso da empresa", () => {
    expect(estaAberto(DIAS, SP, em("2026-11-04T07:59:00-03:00"))).toBe(false);
    expect(estaAberto(DIAS, SP, em("2026-11-04T08:00:00-03:00"))).toBe(true);
    expect(estaAberto(DIAS, SP, em("2026-11-04T17:59:00-03:00"))).toBe(true);
    expect(estaAberto(DIAS, SP, em("2026-11-04T18:00:00-03:00"))).toBe(false);
  });

  it("o mesmo instante está aberto num fuso e fechado em outro", () => {
    const instante = em("2026-11-04T11:00:00Z"); // 08:00 em SP, 03:00 em Nova York
    expect(estaAberto(DIAS, SP, instante)).toBe(true);
    expect(estaAberto(DIAS, "America/New_York", instante)).toBe(false);
  });

  it("dia sem intervalo fica fechado o dia inteiro", () => {
    expect(estaAberto(DIAS, SP, em("2026-11-08T12:00:00-03:00"))).toBe(false); // domingo
  });
});

describe("periodoFechado", () => {
  it("aberto não tem período", () => {
    expect(periodoFechado(DIAS, SP, em("2026-11-04T12:00:00-03:00"))).toBeNull();
  });

  it("a noite e a madrugada seguinte são o MESMO período", () => {
    const noite = periodoFechado(DIAS, SP, em("2026-11-04T22:00:00-03:00"));
    const madrugada = periodoFechado(DIAS, SP, em("2026-11-05T03:00:00-03:00"));
    expect(noite).toBe("2026-11-04T18:00");
    expect(madrugada).toBe(noite);
  });

  it("depois de abrir e fechar de novo o período é outro", () => {
    const hoje = periodoFechado(DIAS, SP, em("2026-11-04T22:00:00-03:00"));
    const amanha = periodoFechado(DIAS, SP, em("2026-11-05T19:00:00-03:00"));
    expect(amanha).toBe("2026-11-05T18:00");
    expect(amanha).not.toBe(hoje);
  });

  it("o fim de semana inteiro é um período só a partir do sábado à tarde", () => {
    const sabado = periodoFechado(DIAS, SP, em("2026-11-07T14:00:00-03:00"));
    const domingo = periodoFechado(DIAS, SP, em("2026-11-08T10:00:00-03:00"));
    const segundaCedo = periodoFechado(DIAS, SP, em("2026-11-09T07:00:00-03:00"));
    expect(sabado).toBe("2026-11-07T13:00");
    expect(domingo).toBe(sabado);
    expect(segundaCedo).toBe(sabado);
  });

  it("cruza a virada do mês e do ano pelo calendário local", () => {
    const dias = [COMERCIAL, COMERCIAL, COMERCIAL, COMERCIAL, COMERCIAL, COMERCIAL, COMERCIAL];
    expect(periodoFechado(dias, SP, em("2027-01-01T02:00:00-03:00"))).toBe("2026-12-31T18:00");
  });

  it("a virada de horário de verão não muda a identidade do período", () => {
    // Nova York: 01/11/2026 às 2h volta para 1h. Mesmo período antes e depois.
    const dias = [COMERCIAL, COMERCIAL, COMERCIAL, COMERCIAL, COMERCIAL, COMERCIAL, COMERCIAL];
    const antes = periodoFechado(dias, "America/New_York", em("2026-11-01T01:00:00-04:00"));
    const depois = periodoFechado(dias, "America/New_York", em("2026-11-01T06:00:00-05:00"));
    expect(antes).toBe("2026-10-31T18:00");
    expect(depois).toBe(antes);
  });

  it("nenhum dia aberto não tem período definível", () => {
    expect(periodoFechado(Array(7).fill(null), SP, em("2026-11-04T12:00:00-03:00"))).toBeNull();
  });
});

describe("a configuração", () => {
  const valida = { ativo: true, dias: DIAS, texto: "Voltamos às 8h" };

  it("aceita a configuração completa", () => {
    expect(foraDoHorarioEntradaSchema.safeParse(valida).success).toBe(true);
  });

  it("texto vazio com o recurso ligado é recusado, e desligado pode", () => {
    expect(foraDoHorarioEntradaSchema.safeParse({ ...valida, texto: "   " }).success).toBe(false);
    expect(foraDoHorarioEntradaSchema.safeParse({ ...valida, ativo: false, texto: "" }).success).toBe(true);
  });

  it("recusa intervalo invertido, hora torta, semana incompleta e ligar sem dia aberto", () => {
    const comDia = (d: unknown) => ({ ...valida, dias: [d, null, null, null, null, null, null] });
    expect(foraDoHorarioEntradaSchema.safeParse(comDia({ inicio: "18:00", fim: "08:00" })).success).toBe(false);
    expect(foraDoHorarioEntradaSchema.safeParse(comDia({ inicio: "08:00", fim: "08:00" })).success).toBe(false);
    expect(foraDoHorarioEntradaSchema.safeParse(comDia({ inicio: "25:00", fim: "26:00" })).success).toBe(false);
    expect(foraDoHorarioEntradaSchema.safeParse({ ...valida, dias: DIAS.slice(0, 6) }).success).toBe(false);
    expect(foraDoHorarioEntradaSchema.safeParse({ ...valida, dias: Array(7).fill(null) }).success).toBe(false);
  });

  it("nasce desligada, e jsonb quebrado não liga nada", () => {
    expect(lerConfigForaDoHorario(null)).toEqual(CONFIG_PADRAO);
    expect(lerConfigForaDoHorario({})).toEqual(CONFIG_PADRAO);
    expect(lerConfigForaDoHorario({ horario_atendimento: { ativo: "true", dias: DIAS, texto: "x" } }).ativo).toBe(false);
    expect(lerConfigForaDoHorario({ horario_atendimento: { ativo: true, dias: [], texto: "x" } }).ativo).toBe(false);
    expect(lerConfigForaDoHorario({ horario_atendimento: { ativo: true, dias: DIAS, texto: "" } }).ativo).toBe(false);
  });
});
