/**
 * GET /api/v1/conversations/[id]/notes/[noteId]/media: a RLS autoriza a linha
 * da nota, e o cliente admin, que ignora a RLS do Storage, só assina o anexo
 * quando ele mora na pasta da organização da sessão.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

import { requireRole } from "@/lib/auth/require-role";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";

vi.mock("@/lib/auth/require-role", () => ({ requireRole: vi.fn() }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: vi.fn() }));
vi.mock("@/lib/supabase/server", () => ({ createClient: vi.fn() }));

import { GET } from "./route";

const ORG = "fb000000-0000-4000-8000-0000000000b1";
const OUTRA = "fb000000-0000-4000-8000-0000000000b2";
const CONVERSA = "fb000000-0000-4000-8000-0000000000c1";
const NOTA = "fb000000-0000-4000-8000-0000000000d1";

let caminhoDaNota: string | null = null;
let assinados: string[] = [];

function sessao() {
  return {
    from: (tabela: string) => {
      const q = {
        select: () => q,
        eq: () => q,
        maybeSingle: async () =>
          tabela === "conversations"
            ? { data: { id: CONVERSA }, error: null }
            : { data: { id: NOTA, conversation_id: CONVERSA, media_storage_path: caminhoDaNota }, error: null },
      };
      return q;
    },
  };
}

function admin() {
  return {
    storage: {
      from: () => ({
        createSignedUrl: async (path: string) => {
          assinados.push(path);
          return { data: { signedUrl: `https://storage.test/${path}` }, error: null };
        },
      }),
    },
  };
}

async function abrir() {
  return GET(new NextRequest(`http://localhost/api/v1/conversations/${CONVERSA}/notes/${NOTA}/media`), {
    params: Promise.resolve({ id: CONVERSA, noteId: NOTA }),
  });
}

beforeEach(() => {
  assinados = [];
  vi.mocked(requireRole).mockResolvedValue({
    ok: true,
    org: { orgId: ORG, role: "agent" },
    user: { id: "u1", idioma: "pt-BR" },
  } as never);
  vi.mocked(createClient).mockResolvedValue(sessao() as never);
  vi.mocked(createAdminClient).mockReturnValue(admin() as never);
});

describe("GET .../notes/[noteId]/media", () => {
  it("anexo apontando para a pasta de outra organização: 404 e nada assinado", async () => {
    caminhoDaNota = `${OUTRA}/${CONVERSA}/note-x.png`;
    const res = await abrir();
    expect(res.status).toBe(404);
    expect(assinados).toEqual([]);
  });

  it("anexo com escape que a URL normalizaria: 404 e nada assinado", async () => {
    caminhoDaNota = `${ORG}/${CONVERSA}/%2e%2e/%2e%2e/${OUTRA}/c/note-x.png`;
    const res = await abrir();
    expect(res.status).toBe(404);
    expect(assinados).toEqual([]);
  });

  it("controle: anexo da pasta da própria organização segue para o link assinado", async () => {
    caminhoDaNota = `${ORG}/${CONVERSA}/note-x.png`;
    const res = await abrir();
    expect(res.status).toBe(302);
    expect(res.headers.get("location")).toBe(`https://storage.test/${ORG}/${CONVERSA}/note-x.png`);
    expect(assinados).toEqual([`${ORG}/${CONVERSA}/note-x.png`]);
  });
});
