/**
 * Quem confirma um compromisso que aguardava confirmação (decisão do dono em
 * 13/11/2026, fixada sem mudar comportamento):
 *
 * - compromisso COMUM: a fala do cliente na conversa basta. A IA chama
 *   `crm_confirm_appointment` e o compromisso fica confirmado.
 * - SERVIÇO com aprovação da equipe: a fala do cliente não substitui a equipe.
 *   O banco recusa a confirmação sem sessão de pessoa
 *   (`service_human_confirmation_required`), o handler a devolve como 403, e a
 *   ferramenta responde sem derrubar o turno e sem dizer que confirmou.
 *
 * O lado do banco das duas regras é medido em
 * `tests/invariants/lote7-pequena.test.ts`.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { ApiError } from "@/lib/api/types";
import type { McpContext } from "@/lib/mcp/types";

const deps = vi.hoisted(() => ({ alterar: vi.fn() }));

vi.mock("@/app/api/v1/agenda/agendamentos/_handler", () => ({
  marcarAgendamentoHandler: vi.fn(),
  horariosLivresHandler: vi.fn(),
  alterarAgendamentoHandler: deps.alterar,
  cancelarAgendamentoHandler: vi.fn(),
}));

import { crmConfirmAppointment } from "./agendamento";

const ctx: McpContext = {
  organizationId: "fb710000-0000-4000-8000-000000000001",
  role: "agent",
  actor: { type: "ai_agent", id: "fb710000-2222-4000-8000-000000000001", role: "ai_operator" },
  apiTokenId: "fb710000-3333-4000-8000-000000000001",
  requestId: "req-fb71",
  supabase: {} as unknown as SupabaseClient,
};

const COMPROMISSO = "fb710000-4444-4000-8000-000000000001";

beforeEach(() => {
  deps.alterar.mockReset();
});

describe("crm_confirm_appointment: quem confirma o quê", () => {
  it("a descrição diz ao modelo que, no compromisso comum, a fala do cliente basta", () => {
    expect(crmConfirmAppointment.description).toContain(
      "Num compromisso comum, a fala do cliente na conversa BASTA para confirmar",
    );
    expect(crmConfirmAppointment.description).toContain("não espere nem peça aprovação da equipe");
  });

  it("e que, no serviço com aprovação da equipe, a reserva continua aguardando a equipe", () => {
    expect(crmConfirmAppointment.description).toContain(
      "Em um serviço que exige aprovação da equipe, a resposta do cliente não substitui essa aprovação",
    );
    expect(crmConfirmAppointment.description).toContain("a reserva continua aguardando a equipe");
  });

  it("compromisso comum: confirma direto, pedindo `confirmed` ao handler", async () => {
    deps.alterar.mockResolvedValue({ id: COMPROMISSO, status: "confirmed", time_zone: "America/Sao_Paulo" });

    const r = (await crmConfirmAppointment.handler({ appointment_id: COMPROMISSO }, ctx)) as Record<string, unknown>;

    expect(r.confirmado).toBe(true);
    expect(deps.alterar).toHaveBeenCalledTimes(1);
    expect(deps.alterar.mock.calls[0]?.[2]).toMatchObject({ id: COMPROMISSO, status: "confirmed" });
  });

  it("serviço com aprovação da equipe: a recusa volta como 'não confirmado', sem derrubar o turno", async () => {
    deps.alterar.mockRejectedValue(
      new ApiError(
        403,
        "forbidden",
        undefined,
        "req-fb71",
        "A confirmação deste serviço depende da equipe. A reserva continua aguardando.",
      ),
    );

    const r = (await crmConfirmAppointment.handler({ appointment_id: COMPROMISSO }, ctx)) as Record<string, unknown>;

    expect(r.confirmado).toBe(false);
    expect(r.motivo).toBe("forbidden");
    // O ensino ao modelo manda deixar com a equipe, e não diz que confirmou.
    expect(String(r.mensagem)).toContain("alguém da equipe confirma");
    expect(r).not.toHaveProperty("compromisso");
  });
});
