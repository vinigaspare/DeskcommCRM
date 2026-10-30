// @vitest-environment node
import { describe, expect, it } from "vitest";

import { atalhosDeHorario, paraCampoLocal } from "@/components/inbox/composer/AgendarMensagem";
import {
  ANTECEDENCIA_MINIMA_MS,
  HORIZONTE_MAXIMO_MS,
  decidirNoDisparo,
  proximaDaSerie,
  validarHorario,
} from "@/lib/mensagens-agendadas/regras";

/**
 * Nautilus: a mensagem agendada pelo atendente. O que se decide sem banco: se o
 * horário pedido serve e se, na hora, a mensagem ainda deve sair.
 */

const AGORA = new Date("2026-10-29T15:00:00Z");

describe("validarHorario", () => {
  it("aceita de 1 minuto a 90 dias à frente", () => {
    expect(validarHorario(new Date(AGORA.getTime() + ANTECEDENCIA_MINIMA_MS), AGORA)).toBe("ok");
    expect(validarHorario(new Date(AGORA.getTime() + HORIZONTE_MAXIMO_MS), AGORA)).toBe("ok");
  });

  it("⛔ recusa o passado e o que é praticamente agora", () => {
    expect(validarHorario(new Date(AGORA.getTime() - 1), AGORA)).toBe("cedo_demais");
    expect(validarHorario(new Date(AGORA.getTime() + 30_000), AGORA)).toBe("cedo_demais");
    expect(validarHorario(new Date("data-invalida"), AGORA)).toBe("cedo_demais");
  });

  it("⛔ recusa além de 90 dias", () => {
    expect(validarHorario(new Date(AGORA.getTime() + HORIZONTE_MAXIMO_MS + 1), AGORA)).toBe("longe_demais");
  });
});

describe("decidirNoDisparo", () => {
  const criadaEm = "2026-10-29T12:00:00Z";

  it("cliente escreveu depois do agendamento: cancela", () => {
    expect(
      decidirNoDisparo({ cancelIfReplied: true, criadaEm, ultimaDoCliente: "2026-10-29T13:00:00Z" }),
    ).toBe("cliente_respondeu");
  });

  it("cliente escreveu só antes do agendamento: sai", () => {
    expect(
      decidirNoDisparo({ cancelIfReplied: true, criadaEm, ultimaDoCliente: "2026-10-29T11:59:00Z" }),
    ).toBe("enviar");
    expect(decidirNoDisparo({ cancelIfReplied: true, criadaEm, ultimaDoCliente: null })).toBe("enviar");
  });

  it("⛔ CONTROLE: com a opção desligada, a resposta do cliente não cancela", () => {
    expect(
      decidirNoDisparo({ cancelIfReplied: false, criadaEm, ultimaDoCliente: "2026-10-29T13:00:00Z" }),
    ).toBe("enviar");
  });
});

describe("os atalhos do relógio", () => {
  it("em 1 hora, amanhã às 9h e a próxima segunda às 9h", () => {
    // quinta 29/10/2026, 10:20 no fuso do navegador
    const quinta = new Date(2026, 9, 29, 10, 20, 33);
    const [umaHora, amanha, segunda] = atalhosDeHorario(quinta);
    expect(paraCampoLocal(umaHora!.quando)).toBe("2026-10-29T11:20");
    expect(paraCampoLocal(amanha!.quando)).toBe("2026-10-30T09:00");
    expect(paraCampoLocal(segunda!.quando)).toBe("2026-11-02T09:00");
  });

  it("numa segunda, a segunda do atalho é a da semana seguinte", () => {
    const segunda = new Date(2026, 10, 2, 8, 0, 0);
    expect(paraCampoLocal(atalhosDeHorario(segunda)[2]!.quando)).toBe("2026-11-09T09:00");
  });
});

describe("a série semanal", () => {
  it("a próxima é 7 dias depois, no mesmo horário", () => {
    const saiu = "2026-10-29T12:00:00.000Z";
    expect(proximaDaSerie(saiu, new Date("2026-10-29T12:00:30Z")).toISOString()).toBe("2026-11-05T12:00:00.000Z");
  });

  it("⛔ rodada atrasada não solta as semanas perdidas: pula para a primeira à frente", () => {
    const saiu = "2026-10-01T12:00:00.000Z";
    const agora = new Date("2026-10-20T08:00:00Z");
    expect(proximaDaSerie(saiu, agora).toISOString()).toBe("2026-10-22T12:00:00.000Z");
  });
});

describe("a rodada e a série (amarração no código)", () => {
  const { readFileSync } = require("node:fs") as typeof import("node:fs");
  const { join } = require("node:path") as typeof import("node:path");
  const raiz = join(__dirname, "..", "..");
  const rodada = readFileSync(join(raiz, "lib/mensagens-agendadas/rodada.ts"), "utf8");
  const migration = readFileSync(
    join(raiz, "supabase/migrations/20261030170000_9910_mensagem_agendada_que_se_repete.sql"),
    "utf8",
  );
  const baseline = readFileSync(join(raiz, "supabase/baseline.sql"), "utf8");

  it("a semanal segue depois de sair e quando o cliente respondeu, e só nesses dois casos", () => {
    expect(rodada).toContain(
      'linha.repeticao === "semanal" && (desfecho === "enviada" || desfecho === "cliente_respondeu")',
    );
  });

  it("a próxima fica na mesma série (a primeira é a dona da série)", () => {
    expect(rodada).toContain("serie_id: linha.serie_id ?? linha.id");
  });

  it("o índice único segura a rodada repetida", () => {
    expect(migration).toMatch(/unique index if not exists scheduled_messages_serie_ocorrencia_uk[\s\S]*\(serie_id, send_at\)/);
  });

  it("o corpo da 9910 está no baseline, sem diferença", () => {
    expect(baseline).toContain(migration.split("\n").slice(2).join("\n"));
  });
});
