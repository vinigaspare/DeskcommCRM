// @vitest-environment node
/**
 * O alarme de prazo da LGPD (`/api/v1/cron/lgpd-sla-watcher`) alcança o pedido de
 * anonimizar a empresa inteira que ainda espera o administrador da instalação.
 *
 * Com a aprovação da plataforma, o `store_redact` pode ficar dias em `received`.
 * O alarme do D+10 tem de continuar valendo para ele: a consulta do cron não pode
 * excluir `received` e tem de incluir `store_redact` no corte de 10 dias. O teste
 * mede a pergunta que o cron faz ao banco e que o pedido devolvido chega ao alarme
 * com o limiar de anonimização.
 */
import { NextRequest } from "next/server";
import { describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({
  filtros: [] as Array<[string, unknown, unknown?]>,
  alarmes: [] as Array<{ id: string; threshold: string }>,
}));

const PEDIDO = {
  id: "f5000000-0000-4000-8000-000000000030",
  organization_id: "f5000000-0000-4000-8000-000000000031",
  request_type: "store_redact",
  status: "received",
  scope: "tenant",
  received_at: "2026-10-28T12:00:00.000Z",
  due_at: "2026-11-18T12:00:00.000Z",
  organizations: { dpo_email: "dpo@loja.test", display_name: "Loja Ficticia", country: "BR" },
};

vi.mock("@/lib/auth/cron-auth", () => ({ autorizaCron: () => true }));
vi.mock("@/lib/audit", () => ({ audit: vi.fn(async () => undefined) }));
vi.mock("@/lib/branding/saida", () => ({ marcaDaSaida: vi.fn(async () => ({})) }));
vi.mock("@/lib/lgpd/sla-alarm", () => ({
  triggerSlaAlarm: vi.fn(async ({ request, threshold }: { request: { id: string }; threshold: string }) => {
    h.alarmes.push({ id: request.id, threshold });
    return { alarmed: true };
  }),
}));
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    from: () => {
      const c: Record<string, unknown> = {};
      c.select = () => c;
      c.not = (col: string, op: unknown, v: unknown) => (h.filtros.push([`not:${col}`, op, v]), c);
      c.or = (v: string) => (h.filtros.push(["or", v]), c);
      c.limit = () => c;
      c.then = (res: (v: unknown) => unknown) => Promise.resolve({ data: [PEDIDO], error: null }).then(res);
      return c;
    },
  }),
}));

import { GET } from "@/app/api/v1/cron/lgpd-sla-watcher/route";

describe("o alarme de prazo alcança o apagar empresa que espera aprovação", () => {
  it("a consulta mantém received e store_redact no corte de 10 dias, e o pedido vira alarme", async () => {
    const res = await GET(new NextRequest("http://localhost/api/v1/cron/lgpd-sla-watcher"));
    expect(res.status).toBe(200);

    const exclusao = h.filtros.find(([f]) => f === "not:status");
    expect(exclusao?.[2]).toBe('("completed","failed")');

    const corte = String(h.filtros.find(([f]) => f === "or")?.[1] ?? "");
    expect(corte).toMatch(/request_type\.in\.\([^)]*\bstore_redact\b[^)]*\),received_at\.lte\./);

    expect(h.alarmes).toEqual([{ id: PEDIDO.id, threshold: "redact_d10" }]);
  });
});
