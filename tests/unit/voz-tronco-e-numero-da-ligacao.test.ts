/**
 * POST /api/v1/calls: por onde a ligação manual sai.
 *
 * - o tronco próprio é sempre o derivado da organização (`PJSIP/org-<uuid>-trunk-endpoint`),
 *   nunca o `endpoint_name` gravado na linha;
 * - empresa que DESLIGOU o tronco próprio não liga pelo tronco global do servidor:
 *   a rota recusa com mensagem clara, sem gravar a ligação nem chamar o ARI;
 * - empresa que nunca cadastrou tronco segue no global (`VOIP_TRUNK_ENDPOINT`);
 * - o número de destino só tem dígitos, com `+` opcional.
 *
 * O ARI é dublado: nada liga.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.hoisted(() => {
  process.env.AI_CRED_AES_KEY ??= "iBc1Z2gYaAH4rEHs1dHQ2dvNQ6t4OfrdE1/Y6OSvtZY=";
});

import { requireRole } from "@/lib/auth/require-role";
import { createClient } from "@/lib/supabase/server";
import { originateCall } from "@/lib/voip/ariClient";

vi.mock("@/lib/impersonate/support", () => ({ requireSupportWrite: vi.fn(async () => null) }));
vi.mock("@/lib/auth/require-role", () => ({ requireRole: vi.fn() }));
vi.mock("@/lib/supabase/server", () => ({ createClient: vi.fn() }));
// A lista de exclusão é lida com o cliente de serviço (o hash do telefone não
// é da sessão). Aqui ela devolve a contagem que o caso escolher.
const exclusao = vi.hoisted(() => ({ contagem: 0, hashes: [] as string[], organizacao: null as unknown }));
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    from: () => {
      const b: Record<string, unknown> = {};
      b.select = () => b;
      b.eq = (c: string, v: unknown) => ((c === "organization_id" ? (exclusao.organizacao = v) : null), b);
      b.in = (_c: string, v: string[]) => ((exclusao.hashes = v), b);
      b.then = (ok: (v: unknown) => unknown) => Promise.resolve({ data: null, count: exclusao.contagem, error: null }).then(ok);
      return b;
    },
  }),
}));
vi.mock("@/lib/audit", () => ({ audit: vi.fn(async () => undefined) }));
vi.mock("@/lib/voip/ariClient", () => ({ originateCall: vi.fn(async () => ({ id: "canal-dublado" })) }));

const ORG = "fe000000-0000-4000-8000-000000000001";
const OUTRA = "fe000000-0000-4000-8000-000000000002";
const GLOBAL = "PJSIP/trunk-endpoint";

type Ficha = { id: string; phone_number: string; is_blocked?: boolean; is_personal?: boolean; consent?: unknown };

/**
 * Supabase da sessão em memória: a linha do tronco, as fichas (com o telefone
 * principal e os extras) e o insert em `voice_calls`. `.in()` filtra de verdade:
 * a ficha só volta quando o número procurado é dela.
 */
function sessao(
  tronco: { endpoint_name: string; is_active: boolean } | null,
  fichas: Ficha[] = [],
  extras: Array<{ contact_id: string; phone_number: string }> = [],
) {
  const inseridas: Array<Record<string, unknown>> = [];
  const de = (tabela: string) => {
    const b: Record<string, unknown> = {};
    const filtros: Array<(l: Record<string, unknown>) => boolean> = [];
    for (const m of ["select", "update", "is", "limit"]) b[m] = () => b;
    b.eq = (c: string, v: unknown) => {
      if (c !== "organization_id") filtros.push((l) => l[c] === v);
      return b;
    };
    b.in = (c: string, vs: unknown[]) => (filtros.push((l) => vs.includes(l[c])), b);
    const linhas = (): Array<Record<string, unknown>> =>
      (tabela === "contacts" ? fichas : tabela === "contact_phones" ? extras : []).filter((l) =>
        filtros.every((f) => f(l as Record<string, unknown>)),
      ) as Array<Record<string, unknown>>;
    b.maybeSingle = async () => ({
      data: tabela === "voip_trunk_settings" ? tronco : (linhas()[0] ?? null),
      error: null,
    });
    b.insert = (linha: Record<string, unknown>) => {
      inseridas.push(linha);
      return b;
    };
    b.single = async () => ({ data: { id: "chamada-1" }, error: null });
    b.then = (ok: (v: unknown) => unknown) => Promise.resolve({ data: linhas(), error: null }).then(ok);
    return b;
  };
  return { cliente: { from: de }, inseridas };
}

function pedido(corpo: Record<string, unknown>) {
  return new Request("http://x/api/v1/calls", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(corpo),
  });
}

async function ligar(tronco: { endpoint_name: string; is_active: boolean } | null, toNumber = "+5511999998888") {
  const s = sessao(tronco);
  vi.mocked(createClient).mockResolvedValue(s.cliente as never);
  const { POST } = await import("@/app/api/v1/calls/route");
  const res = await POST(pedido({ toNumber }) as never);
  return { res, corpo: (await res.json()) as { error?: { code: string; message: string } }, inseridas: s.inseridas };
}

beforeEach(() => {
  vi.clearAllMocks();
  exclusao.contagem = 0;
  exclusao.hashes = [];
  exclusao.organizacao = null;
  vi.mocked(requireRole).mockResolvedValue({
    ok: true,
    user: { id: "gerente-1" },
    org: { orgId: ORG, role: "manager" },
  } as never);
  vi.stubEnv("VOIP_TRUNK_ENDPOINT", GLOBAL);
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("o tronco da ligação manual", () => {
  it("disca pelo endpoint derivado da organização, não pelo nome gravado na linha", async () => {
    const { res } = await ligar({ endpoint_name: `org-${OUTRA}-trunk-endpoint`, is_active: true });
    expect(res.status).toBe(201);
    expect(vi.mocked(originateCall)).toHaveBeenCalledTimes(1);
    expect(vi.mocked(originateCall).mock.calls[0]![0].trunkEndpoint).toBe(`PJSIP/org-${ORG}-trunk-endpoint`);
  });

  it("tronco próprio desligado recusa, sem gravar a ligação nem cair no tronco global", async () => {
    const { res, corpo, inseridas } = await ligar({ endpoint_name: `org-${ORG}-trunk-endpoint`, is_active: false });
    expect(res.status).toBe(422);
    expect(corpo.error?.code).toBe("trunk_disabled");
    expect(corpo.error?.message).toContain("Configurações > Trunk SIP");
    expect(inseridas).toHaveLength(0);
    expect(vi.mocked(originateCall)).not.toHaveBeenCalled();
  });

  it("CONTROLE: empresa que nunca cadastrou tronco segue no global", async () => {
    const { res } = await ligar(null);
    expect(res.status).toBe(201);
    expect(vi.mocked(originateCall).mock.calls[0]![0].trunkEndpoint).toBe(GLOBAL);
  });
});

describe("o número de destino", () => {
  it("com @ ou / é recusado antes de gravar e de discar", async () => {
    for (const toNumber of ["5511999998888@org-outra-trunk-endpoint", "5511999998888/sip:x@y.invalid"]) {
      const { res, inseridas } = await ligar(null, toNumber);
      expect(res.status, toNumber).toBe(422);
      expect(inseridas).toHaveLength(0);
    }
    expect(vi.mocked(originateCall)).not.toHaveBeenCalled();
  });

  it("CONTROLE: número com espaço e hífen é gravado e discado só com dígitos", async () => {
    const { res, inseridas } = await ligar(null, "+55 11 99999-8888");
    expect(res.status).toBe(201);
    expect(inseridas[0]?.peer_phone).toBe("+5511999998888");
    expect(vi.mocked(originateCall).mock.calls[0]![0].toNumber).toBe("+5511999998888");
  });
});

describe("as recusas pelo número (o discador manda só o número)", () => {
  const RECUSOU = "fe000000-0000-4000-8000-000000000010";
  const LIVRE = "fe000000-0000-4000-8000-000000000011";
  const NUMERO = "+5511999998888";

  async function discar(corpo: Record<string, unknown>, fichas: Ficha[] = [], extras: Array<{ contact_id: string; phone_number: string }> = []) {
    const s = sessao(null, fichas, extras);
    vi.mocked(createClient).mockResolvedValue(s.cliente as never);
    const { POST } = await import("@/app/api/v1/calls/route");
    const res = await POST(pedido(corpo) as never);
    return { res, corpo: (await res.json()) as { error?: { code: string; message: string } }, inseridas: s.inseridas };
  }

  it("⭐ número de quem recusou ligação, sem contato no corpo: recusa sem gravar nem discar", async () => {
    const { res, corpo, inseridas } = await discar({ toNumber: NUMERO }, [
      { id: RECUSOU, phone_number: NUMERO, consent: { ligacao: { declined_at: "2026-11-01T00:00:00Z" } } },
    ]);
    expect(res.status).toBe(422);
    expect(corpo.error?.code).toBe("ligacao_recusada");
    expect(inseridas).toHaveLength(0);
    expect(vi.mocked(originateCall)).not.toHaveBeenCalled();
  });

  it("⭐ a outra grafia do nono dígito e o formato nacional também acham a ficha", async () => {
    const ficha = { id: RECUSOU, phone_number: NUMERO, is_blocked: true };
    for (const digitado of ["+551199998888", "11999998888"]) {
      const { res, corpo } = await discar({ toNumber: digitado }, [ficha]);
      expect(res.status, digitado).toBe(422);
      expect(corpo.error?.code, digitado).toBe("ligacao_recusada");
    }
    expect(vi.mocked(originateCall)).not.toHaveBeenCalled();
  });

  it("⭐ número que é telefone extra de uma ficha pessoal: recusa", async () => {
    const { res } = await discar(
      { toNumber: NUMERO },
      [{ id: RECUSOU, phone_number: "+5511977776666", is_personal: true }],
      [{ contact_id: RECUSOU, phone_number: NUMERO }],
    );
    expect(res.status).toBe(403);
    expect(vi.mocked(originateCall)).not.toHaveBeenCalled();
  });

  it("⭐ contato liberado no corpo não empresta a vez ao número de outro contato", async () => {
    const { res, corpo, inseridas } = await discar({ toNumber: NUMERO, contactId: LIVRE }, [
      { id: LIVRE, phone_number: "+5511977776666" },
      { id: RECUSOU, phone_number: NUMERO },
    ]);
    expect(res.status).toBe(422);
    expect(corpo.error?.code).toBe("numero_de_outro_contato");
    expect(inseridas).toHaveLength(0);
  });

  it("⭐ número na lista de exclusão: recusa, consultando pela organização da sessão", async () => {
    exclusao.contagem = 1;
    const { res, corpo, inseridas } = await discar({ toNumber: NUMERO });
    expect(res.status).toBe(422);
    expect(corpo.error?.code).toBe("ligacao_recusada");
    expect(corpo.error?.message).toContain("lista de exclusão");
    expect(exclusao.organizacao).toBe(ORG);
    expect(exclusao.hashes.length).toBeGreaterThan(0);
    expect(inseridas).toHaveLength(0);
  });

  it("CONTROLE: número de contato liberado disca e a ligação fica no histórico dele", async () => {
    const { res, inseridas } = await discar({ toNumber: NUMERO }, [{ id: LIVRE, phone_number: NUMERO }]);
    expect(res.status).toBe(201);
    expect(inseridas[0]?.contact_id).toBe(LIVRE);
  });

  it("CONTROLE: número que nenhuma ficha tem continua discando", async () => {
    const { res, inseridas } = await discar({ toNumber: NUMERO });
    expect(res.status).toBe(201);
    expect(inseridas[0]?.contact_id).toBeNull();
  });
});
