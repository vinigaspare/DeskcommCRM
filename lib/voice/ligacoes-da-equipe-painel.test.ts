/**
 * As ligações da equipe por pessoa, no Painel do gestor: conta só o que saiu,
 * separa quem atendeu, soma o tempo falado, os horários marcados e o canal.
 */
import { describe, expect, it } from "vitest";

import { ligacaoDaEquipe, resumirLigacoesDaEquipe } from "./ligacoes-da-equipe-painel";

describe("ligações da equipe no Painel", () => {
  it("a recusada antes de discar não conta; o resto vira canal, atendimento, duração e resultado", () => {
    expect(ligacaoDaEquipe({ owner_user_id: "ana", provider: "sip", answered_at: null, duration_ms: 0, metadata: { ligacao_humana: { recusa: "webphone_offline" } } })).toBeNull();
    expect(
      ligacaoDaEquipe({ owner_user_id: "ana", provider: "sip", answered_at: "x", duration_ms: 95_400, metadata: { ligacao_humana: { ramal: "1045", resultado: "agendou" } } }),
    ).toEqual({ dono: "ana", canal: "telefone", atendeu: true, duracaoS: 95, resultado: "agendou" });
    expect(ligacaoDaEquipe({ owner_user_id: "bia", provider: "wacalls", answered_at: null, duration_ms: null, metadata: {} })).toEqual({
      dono: "bia",
      canal: "whatsapp",
      atendeu: false,
      duracaoS: 0,
      resultado: null,
    });
  });

  it("agrupa por pessoa, com quem ligou mais primeiro, e dá nome a quem saiu da equipe", () => {
    const r = resumirLigacoesDaEquipe(
      [
        { dono: "ana", canal: "telefone", atendeu: true, duracaoS: 60, resultado: "agendou" },
        { dono: "ana", canal: "whatsapp", atendeu: false, duracaoS: 0, resultado: null },
        { dono: "bia", canal: "telefone", atendeu: true, duracaoS: 30, resultado: "conversou" },
        { dono: null, canal: "telefone", atendeu: false, duracaoS: 0, resultado: null },
      ],
      new Map([
        ["ana", "Ana"],
        ["bia", "Bia"],
      ]),
      "Sem dono",
    );
    expect(r).toMatchObject({ total: 4, atendidas: 2, tempoFaladoS: 90 });
    expect(r.porPessoa).toEqual([
      { id: "ana", nome: "Ana", ligacoes: 2, atendidas: 1, tempoFaladoS: 60, marcaramHorario: 1, peloWhatsapp: 1 },
      { id: "bia", nome: "Bia", ligacoes: 1, atendidas: 1, tempoFaladoS: 30, marcaramHorario: 0, peloWhatsapp: 0 },
      { id: null, nome: "Sem dono", ligacoes: 1, atendidas: 0, tempoFaladoS: 0, marcaramHorario: 0, peloWhatsapp: 0 },
    ]);
  });
});
