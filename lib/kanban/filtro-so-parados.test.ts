import { describe, expect, it } from "vitest";

import { applyFilters, filtersFromParams, filtersToParams } from "@/lib/kanban/filters";
import { estaParado } from "@/lib/nautilus/funil";
import { DIAS_PARA_PARADO } from "@/lib/nautilus/inicio";
import type { Lead } from "@/lib/types/leads";

/**
 * "SÓ PARADOS" NA FAIXA DO FUNIL (lote 4 da revisão visual).
 *
 * O filtro não tem régua própria: é `estaParado`, a mesma conta do Início, do
 * resumo do funil e da ficha. Os casos abaixo conferem as duas pontas (a régua
 * e o filtro) contra os MESMOS negócios, para que mudar uma sem a outra quebre.
 */
const AGORA = new Date("2026-11-18T12:00:00Z");
const DIA = 86_400_000;
const antes = (dias: number) => new Date(AGORA.getTime() - dias * DIA).toISOString();

function negocio(id: string, p: Partial<Lead> = {}): Lead {
  return {
    id,
    title: id,
    stage_id: "e-1",
    status: "open",
    tags: [],
    owner_user_id: null,
    owner_agent_id: null,
    stage_changed_at: antes(DIAS_PARA_PARADO + 2),
    last_activity_at: null,
    expected_close_date: null,
    ...p,
  } as unknown as Lead;
}

const NEGOCIOS = [
  // Sem trocar de etapa nem ter atividade há mais de 3 dias: parado.
  negocio("parado"),
  // Mudou de etapa ontem: não está parado.
  negocio("mudou-ontem", { stage_changed_at: antes(1) }),
  // Etapa antiga, mas atividade ontem: não está parado.
  negocio("mexeu-ontem", { last_activity_at: antes(1) }),
  // Atividade antiga também: parado.
  negocio("mexeu-ha-tempo", { last_activity_at: antes(DIAS_PARA_PARADO + 1) }),
  // Ganho não é parado, por mais velho que seja.
  negocio("ganho", { status: "won" }),
  // Sem carimbo de etapa: a régua não sabe, e não chama de parado.
  negocio("sem-carimbo", { stage_changed_at: null }),
  // Atrasado (previsão vencida) mas mexido ontem: atrasado não é parado.
  negocio("atrasado", { stage_changed_at: antes(1), expected_close_date: "2026-11-01" }),
];

describe("Só parados", () => {
  it("pega exatamente quem a régua do Início chama de parado", () => {
    const filtrados = applyFilters(NEGOCIOS, { stalledOnly: true }, { agora: AGORA });

    expect(filtrados.map((l) => l.id)).toEqual(["parado", "mexeu-ha-tempo"]);
    expect(filtrados.map((l) => l.id)).toEqual(
      NEGOCIOS.filter((l) => estaParado(l, AGORA)).map((l) => l.id),
    );
  });

  it("é outro filtro que \"Só atrasados\": os dois juntos pedem os dois", () => {
    expect(applyFilters(NEGOCIOS, { overdueOnly: true }, { agora: AGORA }).map((l) => l.id)).toEqual([
      "atrasado",
    ]);
    expect(applyFilters(NEGOCIOS, { overdueOnly: true, stalledOnly: true }, { agora: AGORA })).toEqual([]);
  });

  it("desligado, não tira ninguém", () => {
    expect(applyFilters(NEGOCIOS, {}, { agora: AGORA })).toHaveLength(NEGOCIOS.length);
  });

  it("vai e volta pela URL (`?parados=1`), que é o que as visões salvas guardam", () => {
    const qs = filtersToParams({ stalledOnly: true, overdueOnly: true });
    expect(qs).toBe("overdue=1&parados=1");
    const lido = filtersFromParams(new URLSearchParams(qs));
    expect(lido.stalledOnly).toBe(true);
    expect(lido.overdueOnly).toBe(true);
    expect(filtersFromParams(new URLSearchParams("")).stalledOnly).toBeUndefined();
    expect(filtersToParams({ stalledOnly: false })).toBe("");
  });
});
