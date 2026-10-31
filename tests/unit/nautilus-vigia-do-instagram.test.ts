/**
 * Nautilus (9917): o vigia do Instagram. Prova as regras herdadas do vigia do
 * Motor de DM: só o 190 derruba, instabilidade só avisa na 3ª rodada, conta com
 * token de outro sistema nunca é reassinada, vencimento a menos de 14 dias, e o
 * texto do aviso.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

const { lerConta, camposAssinados, assinarConta } = vi.hoisted(() => ({
  lerConta: vi.fn(),
  camposAssinados: vi.fn(),
  assinarConta: vi.fn(),
}));
vi.mock("@/lib/channels/instagram/api", async () => {
  const real = await vi.importActual<typeof import("@/lib/channels/instagram/api")>("@/lib/channels/instagram/api");
  return { ...real, lerConta, camposAssinados, assinarConta };
});

import { ErroDoInstagram } from "@/lib/channels/instagram/api";
import { conferirConta, corpoDoAviso } from "@/lib/channels/instagram/vigia";

function adminSemFila() {
  const q: Record<string, unknown> = {};
  for (const m of ["from", "select", "eq", "like", "lt"]) q[m] = () => q;
  (q as { then: unknown }).then = (ok: (v: unknown) => void) => ok({ count: 0 });
  return q as never;
}

const agora = new Date("2026-10-31T12:00:00Z");
function conta(extra: Record<string, unknown> = {}, vigia: Record<string, unknown> = {}) {
  return {
    id: "s1",
    organizationId: "o1",
    contaId: "178",
    token: "t",
    metadata: { instagram: { vigia } },
    instagram: { usuario: "vinigasparetto", ...extra },
  } as never;
}
const longe = { instagram_token_expira_em: "2026-12-25T07:00:00Z" };

beforeEach(() => {
  lerConta.mockReset().mockResolvedValue({ id: "178", usuario: "vinigasparetto" });
  camposAssinados.mockReset().mockResolvedValue(["messages", "messaging_postbacks", "messaging_seen", "comments"]);
  assinarConta.mockReset().mockResolvedValue({ assinados: [], refeito: true });
});

describe("vigia do Instagram", () => {
  it("conta saudável: nenhum problema", async () => {
    const r = await conferirConta(adminSemFila(), conta(), longe, agora);
    expect(r.problemas).toEqual([]);
    expect(r.falhasSeguidas).toBe(0);
  });

  it("só o erro 190 derruba a chave", async () => {
    lerConta.mockRejectedValue(new ErroDoInstagram("Error validating access token", 190, null, 400));
    const r = await conferirConta(adminSemFila(), conta(), longe, agora);
    expect(r.tokenMorto).toBe(true);
    expect(r.problemas.map((p) => p.chave)).toEqual(["token_caido"]);
  });

  it("instabilidade só vira aviso na 3ª rodada seguida", async () => {
    lerConta.mockRejectedValue(new ErroDoInstagram("Service temporarily unavailable", 2, null, 503));
    const primeira = await conferirConta(adminSemFila(), conta({}, { falhasSeguidas: 0 }), longe, agora);
    expect(primeira.problemas).toEqual([]);
    expect(primeira.falhasSeguidas).toBe(1);
    const terceira = await conferirConta(adminSemFila(), conta({}, { falhasSeguidas: 2 }), longe, agora);
    expect(terceira.problemas.map((p) => p.chave)).toEqual(["meta_instavel"]);
  });

  it("assinatura faltando é refeita sozinha na conta própria", async () => {
    camposAssinados.mockResolvedValue(["messages"]);
    const r = await conferirConta(adminSemFila(), conta(), longe, agora);
    expect(assinarConta).toHaveBeenCalledOnce();
    expect(r.consertos[0]).toContain("assinatura refeita");
    expect(r.problemas).toEqual([]);
  });

  it("conta com token de outro sistema nunca é reassinada", async () => {
    camposAssinados.mockResolvedValue(["comments", "messages"]);
    const ok = await conferirConta(adminSemFila(), conta({ tokenCompartilhado: true }), longe, agora);
    expect(assinarConta).not.toHaveBeenCalled();
    expect(ok.problemas).toEqual([]);
    camposAssinados.mockResolvedValue(["messages"]);
    const falta = await conferirConta(adminSemFila(), conta({ tokenCompartilhado: true }), longe, agora);
    expect(assinarConta).not.toHaveBeenCalled();
    expect(falta.problemas.map((p) => p.chave)).toEqual(["assinatura"]);
  });

  it("o 613 espera a próxima rodada em vez de avisar", async () => {
    camposAssinados.mockResolvedValue(["messages"]);
    assinarConta.mockRejectedValue(new ErroDoInstagram("too many calls", 613, null, 400));
    const r = await conferirConta(adminSemFila(), conta(), longe, agora);
    expect(r.problemas).toEqual([]);
    expect(r.consertos[0]).toContain("esperar");
  });

  it("avisa a chave a menos de 14 dias de vencer", async () => {
    const r = await conferirConta(adminSemFila(), conta(), { instagram_token_expira_em: "2026-11-10T00:00:00Z" }, agora);
    expect(r.problemas).toEqual([{ chave: "token_vencendo", detalhe: "vence em 9 dia(s)" }]);
  });

  it("o aviso nomeia a conta e lista os problemas", () => {
    const corpo = corpoDoAviso("vinigasparetto", [{ chave: "token_vencendo", detalhe: "vence em 9 dia(s)" }]);
    expect(corpo).toContain("@vinigasparetto precisa de atenção");
    expect(corpo).toContain("vence em 9 dia(s)");
  });
});
