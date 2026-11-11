/**
 * A sessão de voz gravada só é usada quando o nome dela, no serviço de voz, não
 * afirma outra empresa. O id só é gravado pelo servidor (migration 9956); esta é
 * a segunda conferência, feita na hora de usar.
 */
import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/logger", () => ({ logger: { warn: vi.fn(), error: vi.fn() } }));

import { sessaoEhDeOutraEmpresa } from "./nome-da-sessao";
import { resolveWacallsSession } from "./session";

const ORG = "11111111-1111-4111-8111-111111111111";

function banco(wacallsSessionId: string | null) {
  const q = {
    select: () => q,
    eq: () => q,
    is: () => q,
    maybeSingle: async () => ({ data: { id: "canal", wacalls_session_id: wacallsSessionId }, error: null }),
  };
  return { from: () => q } as never;
}

describe("sessaoEhDeOutraEmpresa", () => {
  it("o nome da própria empresa, inteiro ou legado, é dela", () => {
    expect(sessaoEhDeOutraEmpresa(`org_${ORG}`, ORG)).toBe(false);
    expect(sessaoEhDeOutraEmpresa("org_11111111", ORG)).toBe(false);
  });
  it("o nome de outra empresa não é dela; sem nome no padrão, a régua é o banco", () => {
    expect(sessaoEhDeOutraEmpresa("org_22222222-2222-4222-8222-222222222222", ORG)).toBe(true);
    expect(sessaoEhDeOutraEmpresa("org_22222222", ORG)).toBe(true);
    expect(sessaoEhDeOutraEmpresa("", ORG)).toBe(false);
    expect(sessaoEhDeOutraEmpresa(null, ORG)).toBe(false);
  });
});

describe("resolveWacallsSession", () => {
  it("sessão gravada com o nome de outra empresa não é usada", async () => {
    const lista = { listSessions: async () => [{ id: "s1", name: "org_22222222-2222-4222-8222-222222222222" }] };
    expect(await resolveWacallsSession(banco("s1"), ORG, lista)).toBeNull();
  });
  it("sessão com o nome desta empresa é usada", async () => {
    const lista = { listSessions: async () => [{ id: "s1", name: `org_${ORG}` }] };
    expect(await resolveWacallsSession(banco("s1"), ORG, lista)).toEqual({ channelSessionId: "canal", wacallsSessionId: "s1" });
  });
  it("sem a lista do serviço, vale o id gravado", async () => {
    const lista = { listSessions: async () => Promise.reject(new Error("fora do ar")) };
    expect(await resolveWacallsSession(banco("s1"), ORG, lista)).toEqual({ channelSessionId: "canal", wacallsSessionId: "s1" });
  });
});
