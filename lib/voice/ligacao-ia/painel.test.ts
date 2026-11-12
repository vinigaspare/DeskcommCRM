/**
 * As ligações da IA no Painel do gestor (6.6, Fase 4): a régua de concluída e
 * atendida, a conta por campanha, a faixa de horário no fuso da empresa e a
 * planilha.
 */
import { describe, expect, it } from "vitest";

import { ligacaoParaPainel } from "./painel-carregar";
import { ligacoesDaIaEmCsv, resumirLigacoesDaIa, type LigacaoParaPainel } from "./painel";

const l = (p: Partial<LigacaoParaPainel>): LigacaoParaPainel => ({
  quando: "2026-11-11T13:30:00Z", // 10h30 em São Paulo
  resultado: "qualificado",
  duracaoS: 60,
  nota: null,
  campanhaId: null,
  ...p,
});
const opcoes = { fuso: "America/Sao_Paulo", nomes: new Map([["c1", "Validação de base"]]), foraDeCampanha: "Fora de campanha" };

describe("ligações da IA no painel", () => {
  it("recusada não conta como ligação; não atendeu e falhou não contam como atendida", () => {
    const r = resumirLigacoesDaIa(
      [l({}), l({ resultado: "nao_atendeu", duracaoS: 30 }), l({ resultado: "falhou" }), l({ resultado: "recusada" }), l({ resultado: null })],
      opcoes,
    );
    expect(r).toMatchObject({ total: 5, concluidas: 3, atendidas: 1, tempoFaladoS: 60 });
    expect(r.taxaDeAtendimento).toBeCloseTo(1 / 3);
  });

  it("separa por campanha, com a fora de campanha por último e a nota média de cada uma", () => {
    const r = resumirLigacoesDaIa(
      [
        l({ nota: 8 }),
        l({ campanhaId: "c1", resultado: "numero_confirmado", nota: 9 }),
        l({ campanhaId: "c1", resultado: "numero_confirmado", nota: 6 }),
        l({ campanhaId: "c1", resultado: "nao_atendeu" }),
      ],
      opcoes,
    );
    expect(r.porCampanha.map((c) => c.nome)).toEqual(["Validação de base", "Fora de campanha"]);
    expect(r.porCampanha[0]).toMatchObject({ ligacoes: 3, atendidas: 2, validadas: 2, notaMedia: 7.5 });
    expect(r.porCampanha[1]).toMatchObject({ ligacoes: 1, qualificadas: 1, notaMedia: 8 });
    expect(r.notaMedia).toBe(7.7);
  });

  it("agrupa em faixas de 2 horas no fuso da empresa", () => {
    const r = resumirLigacoesDaIa(
      [l({}), l({ quando: "2026-11-11T12:10:00Z", resultado: "nao_atendeu" }), l({ quando: "2026-11-11T17:59:00Z" })],
      opcoes,
    );
    expect(r.porFaixa).toEqual([
      { inicio: 8, ligacoes: 1, atendidas: 0 },
      { inicio: 10, ligacoes: 1, atendidas: 1 },
      { inicio: 14, ligacoes: 1, atendidas: 1 },
    ]);
  });

  it("a planilha usa ; e vírgula decimal, e neutraliza célula que começa com fórmula", () => {
    const r = resumirLigacoesDaIa([l({ campanhaId: "c9", nota: 7 }), l({ campanhaId: "c9", resultado: "nao_atendeu" })], {
      ...opcoes,
      nomes: new Map([["c9", "=HYPERLINK(1)"]]),
    });
    const csv = ligacoesDaIaEmCsv(r, ["Campanha", "Ligações", "Atendidas", "Taxa", "Validadas", "Qualificadas", "Confirmaram", "Acordos", "Nota"]);
    expect(csv.split("\n")[1]).toBe("'=HYPERLINK(1);2;1;50;0;1;0;0;7");
  });

  it("a planilha neutraliza a fórmula também no meio do nome, depois de um separador", () => {
    const r = resumirLigacoesDaIa([l({ campanhaId: "c9", nota: 7 })], {
      ...opcoes,
      nomes: new Map([["c9", "Cobrança;=1+1"]]),
    });
    const csv = ligacoesDaIaEmCsv(r, ["Campanha", "Ligações", "Atendidas", "Taxa", "Validadas", "Qualificadas", "Confirmaram", "Acordos", "Nota"]);
    expect(csv.split("\n")[1]).toBe(`"Cobrança;'=1+1";1;1;100;0;1;0;0;7`);
  });

  it("lê a linha do banco: hora da discagem, campanha, nota e duração", () => {
    const lida = ligacaoParaPainel({
      started_at: "2026-11-11T13:00:00Z",
      duration_ms: 75_400,
      metadata: {
        elevenlabs: { pedida_em: "2026-11-11T13:05:00Z", avaliacao: { nota: 9 } },
        ligacao_ia: {
          motivo: "validar_numero",
          agendada_para: "2026-11-11T13:00:00Z",
          pedida_em: "2026-11-11T13:00:00Z",
          pedida_por: { tipo: "campanha", id: "c1" },
          resultado: "numero_confirmado",
        },
      } as never,
    });
    expect(lida).toEqual({ quando: "2026-11-11T13:05:00Z", resultado: "numero_confirmado", duracaoS: 75, nota: 9, campanhaId: "c1" });
    expect(ligacaoParaPainel({ started_at: "x", duration_ms: null, metadata: {} })).toBeNull();
  });
});
