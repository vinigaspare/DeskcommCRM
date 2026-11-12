/**
 * A rodada do prazo dos domínios de e-mail: trilha na empresa dona de cada
 * domínio solto, e nada na trilha quando não soltou nada.
 */
import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/env", () => ({ env: { INTERNAL_SECRET: "segredo", INTERNAL_CRON_SECRET: "" } }));
vi.mock("@/lib/audit", () => ({ audit: vi.fn(async () => undefined) }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: vi.fn(() => ({})) }));
vi.mock("@/lib/email-marketing/dominios", () => ({ expirarDominiosPendentes: vi.fn() }));

import { audit } from "@/lib/audit";
import { expirarDominiosPendentes } from "@/lib/email-marketing/dominios";

import { GET } from "./route";

const req = (segredo = "segredo") =>
  new NextRequest("http://localhost/api/v1/cron/email-dominios-pendentes", {
    headers: { authorization: `Bearer ${segredo}` },
  });

beforeEach(() => vi.clearAllMocks());

describe("email-dominios-pendentes", () => {
  it("audita cada domínio solto na empresa dona", async () => {
    vi.mocked(expirarDominiosPendentes).mockResolvedValue({
      examinados: 2,
      mantidos: 1,
      expirados: [{ id: "d1", organizationId: "org-a", dominio: "a.com.br" }],
    });
    const res = await GET(req());
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ data: { examinados: 2, expirados: 1, mantidos: 1 } });
    expect(audit).toHaveBeenCalledTimes(1);
    expect(audit).toHaveBeenCalledWith(
      expect.objectContaining({ action: "email.dominio_expirado", organizationId: "org-a", resourceId: "d1" }),
    );
  });

  it("rodada que não soltou nada não audita", async () => {
    vi.mocked(expirarDominiosPendentes).mockResolvedValue({ examinados: 0, mantidos: 0, expirados: [] });
    const res = await GET(req());
    expect(res.status).toBe(200);
    expect(audit).not.toHaveBeenCalled();
  });

  it("sem o segredo do cron, recusa sem varrer", async () => {
    const res = await GET(req("errado"));
    expect(res.status).toBe(403);
    expect(expirarDominiosPendentes).not.toHaveBeenCalled();
  });
});
