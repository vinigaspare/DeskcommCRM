/**
 * 6.4 do pós-virada: quem avisa que não vem é remarcado na mesma conversa.
 *
 * A resposta do agente sempre sai pelo número da conversa (`send_message` só
 * leva o `conversationId`), então "mesmo canal e mesmo número" já vale. O que
 * faltava era o agente saber o que fazer com "não vou poder ir": a frase não
 * aciona o roteiro de agenda, e sem instrução ele desmarcava ou passava para a
 * equipe. A instrução entra junto do bloco da agenda, só quando o contato tem
 * compromisso marcado, e não leva id cru (a projeção tira id do sistema do que
 * o agente lê; ele pega o id com crm_list_appointments).
 */
import { describe, expect, it } from "vitest";

import { AVISO_DE_QUE_NAO_VEM } from "@/lib/agent-engine/agent/abertura/ritual";
import { ritualBlocks } from "@/lib/agent-engine/agent/inbound-turn";

const contexto = { contact: { name: "Cliente", email: null } } as never;

describe("cliente avisa que não vem", () => {
  it("com compromisso marcado, o agente recebe a instrução de remarcar na conversa", () => {
    const t = ritualBlocks(null, null, contexto, "sem notas", false, "- 2026-11-04T14:00:00-03:00 — Consulta (confirmed)").join("\n");
    expect(t).toContain(AVISO_DE_QUE_NAO_VEM);
  });

  it("sem compromisso, a instrução não entra (o bloco é pago em toda conversa)", () => {
    const t = ritualBlocks(null, null, contexto, "sem notas", false, "").join("\n");
    expect(t).not.toContain(AVISO_DE_QUE_NAO_VEM);
  });

  it("propõe dois horários, remarca o mesmo compromisso e só chama a equipe se o cliente pedir", () => {
    expect(AVISO_DE_QUE_NAO_VEM).toContain("dois horários livres");
    expect(AVISO_DE_QUE_NAO_VEM).toContain("crm_find_free_slots");
    expect(AVISO_DE_QUE_NAO_VEM).toContain("crm_reschedule_appointment");
    expect(AVISO_DE_QUE_NAO_VEM).toContain("crm_list_appointments");
    expect(AVISO_DE_QUE_NAO_VEM).toContain("Só passe para a equipe se ele pedir");
    expect(AVISO_DE_QUE_NAO_VEM).not.toMatch(/[0-9a-f]{8}-[0-9a-f]{4}-/);
  });
});
