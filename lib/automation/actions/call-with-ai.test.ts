import { beforeEach, describe, expect, it, vi } from "vitest";

const pedidos = vi.hoisted(() => ({ lista: [] as Array<Record<string, unknown>>, resposta: null as unknown }));

vi.mock("@/lib/voice/ligacao-ia/pedir", () => ({
  pedirLigacaoDaIa: async (_admin: unknown, p: Record<string, unknown>) => {
    pedidos.lista.push(p);
    return pedidos.resposta;
  },
}));

import { getAction } from "@/lib/automation/actions";
import "./call-with-ai";

function ctx(context: Record<string, unknown>, negociosAbertos: Array<Record<string, unknown>> = []) {
  const consulta = {
    select: () => consulta,
    eq: () => consulta,
    then: (ok: (r: unknown) => unknown) => Promise.resolve({ data: negociosAbertos, error: null }).then(ok),
  };
  return {
    organizationId: "org-1",
    ruleId: "regra-1",
    ruleName: "Confirmar agenda",
    requestId: "req",
    admin: { from: () => consulta },
    context,
  } as never;
}

beforeEach(() => {
  pedidos.lista = [];
  pedidos.resposta = { ok: true, ligacaoId: "lig-1", agendadaPara: "2026-11-04T11:30:00.000Z", jaEstavaNaFila: false };
});

describe("ação call_with_ai", () => {
  const executar = (c: unknown, config: Record<string, unknown>) => getAction("call_with_ai")!.execute(c as never, config);

  it("sem motivo válido, não pede nada", async () => {
    expect(await executar(ctx({ lead: { id: "n1" } }), { motivo: "vender" })).toMatchObject({ status: "skipped" });
    expect(pedidos.lista).toHaveLength(0);
  });

  it("gatilho de negócio: pede pela regra, em nome da automação", async () => {
    const r = await executar(ctx({ lead: { id: "n1" } }), { motivo: "retomar" });
    expect(r).toMatchObject({ status: "success", detail: { voice_call_id: "lig-1" } });
    expect(pedidos.lista[0]).toMatchObject({ leadId: "n1", motivo: "retomar", pedidaPor: { tipo: "automacao", id: "regra-1" } });
  });

  it("gatilho de agendamento: acha o negócio aberto e liga N horas antes do horário", async () => {
    const aberto = { id: "n2", organization_id: "org-1", pipeline_id: "p1", status: "open", last_activity_at: null, created_at: "2026-11-01T00:00:00Z" };
    await executar(
      ctx({ appointment: { id: "a1", starts_at: "2026-11-05T17:00:00.000Z" }, contact: { id: "c1" } }, [aberto]),
      { motivo: "confirmar_agenda", horas_antes: 24 },
    );
    expect(pedidos.lista[0]).toMatchObject({ leadId: "n2", appointmentId: "a1" });
    expect((pedidos.lista[0]!.naoAntesDe as Date).toISOString()).toBe("2026-11-04T17:00:00.000Z");
  });

  it("contato sem negócio aberto: pula, não adivinha", async () => {
    expect(await executar(ctx({ contact: { id: "c1" } }, []), { motivo: "retomar" })).toMatchObject({
      status: "skipped",
      detail: { reason: "sem_negocio_aberto" },
    });
  });

  it("a regra recusou (pediu para sair): pula com o motivo, não é falha", async () => {
    pedidos.resposta = { ok: false, motivo: "contato_bloqueado", mensagem: "x" };
    expect(await executar(ctx({ lead: { id: "n1" } }), { motivo: "retomar" })).toMatchObject({
      status: "skipped",
      detail: { reason: "contato_bloqueado" },
    });
  });
});
