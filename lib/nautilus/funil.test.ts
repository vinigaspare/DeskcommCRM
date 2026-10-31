import { describe, expect, it } from "vitest";

import { estaParado, resumoDoFunil } from "./funil";

const AGORA = new Date("2026-10-31T12:00:00Z");
const etapas = [
  { id: "e2", name: "Negociando", position: 2, is_won: false, is_lost: false },
  { id: "e1", name: "Novo contato", position: 1, is_won: false, is_lost: false },
  { id: "g", name: "Fechou", position: 3, is_won: true, is_lost: false },
];
const negocio = (p: Partial<Parameters<typeof estaParado>[0]>) => ({
  id: "x",
  stage_id: "e1",
  status: "open" as const,
  value_cents: null,
  stage_changed_at: "2026-10-30T12:00:00Z",
  last_activity_at: null,
  ...p,
});

describe("estaParado", () => {
  it("parado é aberto, sem mudar de etapa nem ter atividade há mais de 3 dias", () => {
    expect(estaParado(negocio({ stage_changed_at: "2026-10-20T00:00:00Z" }), AGORA)).toBe(true);
    expect(estaParado(negocio({ stage_changed_at: "2026-10-20T00:00:00Z", last_activity_at: "2026-10-30T00:00:00Z" }), AGORA)).toBe(false);
    expect(estaParado(negocio({ stage_changed_at: "2026-10-30T00:00:00Z" }), AGORA)).toBe(false);
    expect(estaParado(negocio({ status: "won", stage_changed_at: "2026-10-01T00:00:00Z" }), AGORA)).toBe(false);
  });
});

describe("resumoDoFunil", () => {
  it("conta acúmulo na primeira etapa, sem valor e parados só entre os abertos", () => {
    const r = resumoDoFunil(
      [
        negocio({ id: "a" }),
        negocio({ id: "b", stage_changed_at: "2026-10-01T00:00:00Z" }),
        negocio({ id: "c", stage_id: "e2", value_cents: 50000 }),
        negocio({ id: "d", status: "won", stage_id: "g" }),
      ],
      etapas,
      AGORA,
    );
    expect(r).toEqual({ abertos: 3, acumuloNaPrimeira: { etapa: "Novo contato", total: 2 }, semValor: 2, parados: 1 });
  });

  it("sem acúmulo quando a primeira etapa não passa da metade", () => {
    const r = resumoDoFunil([negocio({ id: "a" }), negocio({ id: "c", stage_id: "e2" })], etapas, AGORA);
    expect(r.acumuloNaPrimeira).toBeNull();
  });
});
