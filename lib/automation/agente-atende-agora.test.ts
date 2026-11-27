import { describe, expect, it } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";

import { evaluateConditions } from "@/lib/automation/conditions";

import { agentesQueAtendemAgora, regrasCitamAgenteAtendeAgora } from "./agente-atende-agora";

const AGENTE = "11111111-0000-4000-8000-000000000001";
const PAUSADO = "11111111-0000-4000-8000-000000000002";

const JANELA_FORA = {
  filters: {
    business_hours: {
      timezone: "America/Sao_Paulo",
      start: "08:00",
      end: "18:00",
      weekdays: [1, 2, 3, 4, 5],
      modo: "fora",
      feriados: ["12-25"],
    },
  },
};

function adminCom(linhas: unknown[]): SupabaseClient {
  const consulta = {
    select: () => consulta,
    eq: () => consulta,
    is: () => consulta,
    not: () => Promise.resolve({ data: linhas, error: null }),
  };
  return { from: () => consulta } as unknown as SupabaseClient;
}

describe("agente_atende_agora nas regras", () => {
  it("só é calculado quando a regra cita o campo (condição ou passo)", () => {
    expect(
      regrasCitamAgenteAtendeAgora([
        { conditions: [{ field: "lead.tags", op: "contains", value: "x" }] },
      ]),
    ).toBe(false);
    expect(
      regrasCitamAgenteAtendeAgora([
        {
          conditions: [],
          actions: [
            {
              type: "se",
              config: {
                condicoes: [{ field: `agente_atende_agora.${AGENTE}`, op: "eq", value: "true" }],
              },
            },
          ],
        },
      ]),
    ).toBe(true);
  });

  it("lê a janela publicada: terça 10h não atende, terça 20h e Natal atendem; pausado fica de fora", async () => {
    const linhas = [
      {
        id: AGENTE,
        is_active: true,
        paused_at: null,
        ai_agent_versions: { trigger_config: JANELA_FORA },
      },
      {
        id: PAUSADO,
        is_active: true,
        paused_at: "2026-11-01T00:00:00Z",
        ai_agent_versions: { trigger_config: JANELA_FORA },
      },
    ];
    const terca10 = await agentesQueAtendemAgora(
      adminCom(linhas),
      "org",
      new Date("2026-12-01T10:00:00-03:00"),
    );
    expect(terca10).toEqual({ [AGENTE]: false });
    const terca20 = await agentesQueAtendemAgora(
      adminCom(linhas),
      "org",
      new Date("2026-12-01T20:00:00-03:00"),
    );
    expect(terca20[AGENTE]).toBe(true);
    const natal = await agentesQueAtendemAgora(
      adminCom(linhas),
      "org",
      new Date("2026-12-25T10:00:00-03:00"),
    );
    expect(natal[AGENTE]).toBe(true);

    const cond = [{ field: `agente_atende_agora.${AGENTE}`, op: "eq" as const, value: "true" }];
    expect(evaluateConditions(cond, { agente_atende_agora: terca10 })).toBe(false);
    expect(evaluateConditions(cond, { agente_atende_agora: terca20 })).toBe(true);
    // Agente ausente (sem publicação, pausado): o ramo "sim" não roda.
    expect(
      evaluateConditions([{ field: `agente_atende_agora.${PAUSADO}`, op: "eq", value: "true" }], {
        agente_atende_agora: terca20,
      }),
    ).toBe(false);
  });
});
