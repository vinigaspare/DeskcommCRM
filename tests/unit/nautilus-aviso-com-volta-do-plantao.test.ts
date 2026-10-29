// @vitest-environment node
import { describe, expect, it } from "vitest";

import { textoDoAviso, type MotivoDoAviso } from "@/lib/escalacao/aviso-ao-lead";
import { primeiraVoltaDoPlantao, type QuemPodeAssumir } from "@/lib/escalacao/disponibilidade";
import { proximoInicioDoPlantao } from "@/lib/routing/eligibility";

/**
 * Nautilus: o aviso de passagem para humano diz QUANDO a equipe volta, e sai no
 * estilo do WhatsApp (sem ponto, uma ideia por linha).
 *
 * Antes, com ninguém de plantão, o cliente lia "Agora não tem ninguém livre;
 * deixei sua solicitação anotada para o time." e não sabia se era em uma hora
 * ou na semana seguinte (conversa de teste de 29/10/2026).
 */

const SEG_A_SEX = {
  timezone: "America/Sao_Paulo",
  windows: [1, 2, 3, 4, 5].map((dow) => ({ dow, start: "08:00", end: "18:00" })),
};
const LEAD = "11111111-1111-4111-8111-111111111111";
const MOTIVOS: MotivoDoAviso[] = ["pediu_humano", "suspeita_de_opt_out", "orcamento_de_ia", "outro"];

describe("proximoInicioDoPlantao", () => {
  it("de madrugada, antes do plantão, é hoje", () => {
    // quinta 29/10/2026, 06:00 em São Paulo
    expect(proximoInicioDoPlantao(SEG_A_SEX, new Date("2026-10-29T09:00:00Z"))).toEqual({
      diasAFrente: 0,
      dow: 4,
      inicio: "08:00",
    });
  });

  it("à noite, é o dia seguinte", () => {
    // quarta 28/10/2026, 23:00 em São Paulo
    expect(proximoInicioDoPlantao(SEG_A_SEX, new Date("2026-10-29T02:00:00Z"))).toEqual({
      diasAFrente: 1,
      dow: 4,
      inicio: "08:00",
    });
  });

  it("sexta à noite pula o fim de semana", () => {
    // sexta 30/10/2026, 19:00 em São Paulo
    expect(proximoInicioDoPlantao(SEG_A_SEX, new Date("2026-10-30T22:00:00Z"))).toEqual({
      diasAFrente: 3,
      dow: 1,
      inicio: "08:00",
    });
  });

  it("⛔ agenda sem janela é sempre de plantão, e não tem volta", () => {
    expect(proximoInicioDoPlantao({ timezone: "America/Sao_Paulo", windows: [] }, new Date())).toBeNull();
    expect(proximoInicioDoPlantao(null, new Date())).toBeNull();
  });
});

describe("primeiraVoltaDoPlantao", () => {
  it("entre duas agendas, vale quem volta primeiro", () => {
    const tarde = {
      timezone: "America/Sao_Paulo",
      windows: [{ dow: 4, start: "13:00", end: "18:00" }],
    };
    const manha = {
      timezone: "America/Sao_Paulo",
      windows: [{ dow: 4, start: "09:00", end: "12:00" }],
    };
    // quinta 29/10/2026, 06:00 em São Paulo
    expect(primeiraVoltaDoPlantao([tarde, manha], new Date("2026-10-29T09:00:00Z"))).toEqual({
      diasAFrente: 0,
      dow: 4,
      inicio: "09:00",
    });
  });

  it("ninguém com janela: não se sabe a volta", () => {
    expect(primeiraVoltaDoPlantao([null, { timezone: "UTC", windows: [] }], new Date())).toBeNull();
  });
});

describe("o aviso com a volta da equipe", () => {
  const fora = (dias: number, dow: number, inicio = "08:00"): QuemPodeAssumir => ({
    disponiveis: 0,
    total: 2,
    voltaEm: { diasAFrente: dias, dow, inicio },
  });

  it("diz o dia e a hora em que a equipe volta", () => {
    expect(textoDoAviso("outro", fora(0, 4, "14:00"), LEAD)).toContain("hoje às 14:00");
    expect(textoDoAviso("outro", fora(1, 4), LEAD)).toContain("amanhã às 08:00");
    expect(textoDoAviso("outro", fora(3, 1), LEAD)).toContain("na segunda às 08:00");
    expect(textoDoAviso("outro", fora(2, 6, "09:00"), LEAD)).toContain("no sábado às 09:00");
  });

  it("há 3 redações diferentes entre leads, todas com a hora", () => {
    const textos = new Set<string>();
    for (let i = 0; i < 60; i++) {
      const t = textoDoAviso("pediu_humano", fora(1, 4), `lead-${i}`);
      expect(t).toContain("amanhã às 08:00");
      expect(t).not.toContain("{quando}");
      textos.add(t.split("\n")[1]!);
    }
    expect(textos.size).toBe(3);
  });

  it("⛔ CONTROLE: com gente de plantão, não fala de volta", () => {
    const t = textoDoAviso("outro", { disponiveis: 1, total: 2, voltaEm: { diasAFrente: 1, dow: 4, inicio: "08:00" } }, LEAD);
    expect(t).not.toMatch(/volta|amanhã/i);
    expect(t).toMatch(/aguard|fica por aqui/i);
  });

  it("⛔ quem pediu para parar não ouve sobre a volta da equipe", () => {
    const t = textoDoAviso("suspeita_de_opt_out", fora(1, 4), LEAD);
    expect(t).not.toMatch(/amanhã|volta/i);
  });

  it("em espanhol, a hora sai em espanhol", () => {
    const t = textoDoAviso("outro", fora(1, 4), LEAD, "es");
    expect(t).toContain("mañana a las 08:00");
    expect(textoDoAviso("outro", fora(3, 1), LEAD, "es")).toContain("el lunes a las 08:00");
  });

  it("idioma sem frase de volta (turco) cai no fecho de expediente, sem placeholder", () => {
    const t = textoDoAviso("outro", fora(1, 4), LEAD, "tr");
    expect(t).not.toContain("{quando}");
    expect(t).not.toContain("08:00");
  });
});

describe("estilo do WhatsApp em português", () => {
  const estados: Array<QuemPodeAssumir | null> = [
    null,
    { disponiveis: 0, total: 0 },
    { disponiveis: 0, total: 3 },
    { disponiveis: 2, total: 3 },
    { disponiveis: 0, total: 3, voltaEm: { diasAFrente: 1, dow: 4, inicio: "08:00" } },
  ];

  it("nenhum aviso tem ponto, e abertura e fecho ficam em linhas separadas", () => {
    for (const motivo of MOTIVOS) {
      for (const quem of estados) {
        for (let i = 0; i < 12; i++) {
          const t = textoDoAviso(motivo, quem, `lead-${i}`);
          expect(t, `${motivo} ${JSON.stringify(quem)}`).not.toContain(".");
          expect(t.split("\n")).toHaveLength(2);
        }
      }
    }
  });
});
