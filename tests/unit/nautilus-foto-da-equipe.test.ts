// @vitest-environment node
import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { enderecoDaFoto, fotoDoPerfil, fotoPertenceAPessoa, iniciaisDe } from "@/lib/equipe/foto";

/**
 * Nautilus: a foto da pessoa da equipe. O bucket é privado e a foto só sai pela
 * rota, para quem é da mesma empresa. O envio decide o tipo pelos bytes e grava
 * o CAMINHO no perfil, nunca a URL.
 */

const ALFA = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const BETA = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const ANA = "11111111-1111-4111-8111-111111111111"; // Alfa
const BRUNO = "22222222-2222-4222-8222-222222222222"; // Alfa
const BIA = "44444444-4444-4444-8444-444444444444"; // Beta
const ARQUIVO = "0f0f0f0f-0000-4000-8000-000000000001";

describe("as regras da foto", () => {
  it("o caminho só vale se for desta pessoa e na forma que a rota gera", () => {
    expect(fotoPertenceAPessoa(`${ANA}/${ARQUIVO}.png`, ANA)).toBe(true);
    expect(fotoPertenceAPessoa(`${BRUNO}/${ARQUIVO}.png`, ANA)).toBe(false);
    expect(fotoPertenceAPessoa(`${ANA}/../${BRUNO}/${ARQUIVO}.png`, ANA)).toBe(false);
    expect(fotoPertenceAPessoa(`${ANA}/${ARQUIVO}.svg`, ANA)).toBe(false);
    expect(fotoPertenceAPessoa(null, ANA)).toBe(false);
  });

  it("a foto que subiu vence o link antigo; sem nada, nulo", () => {
    expect(fotoDoPerfil(ANA, { avatar_path: `${ANA}/${ARQUIVO}.jpg`, avatar_url: "https://x/y.png" })).toBe(
      `/api/v1/equipe/pessoas/${ANA}/foto?v=${ARQUIVO}`,
    );
    expect(fotoDoPerfil(ANA, { avatar_path: `${BRUNO}/${ARQUIVO}.jpg`, avatar_url: "https://x/y.png" })).toBe(
      "https://x/y.png",
    );
    expect(fotoDoPerfil(ANA, {})).toBeNull();
    expect(enderecoDaFoto(ANA, `${ANA}/${ARQUIVO}.png`)).toBe(`/api/v1/equipe/pessoas/${ANA}/foto?v=${ARQUIVO}`);
  });

  it("as iniciais: primeira e última palavra", () => {
    expect(iniciaisDe("Ana Maria Souza")).toBe("AS");
    expect(iniciaisDe("bruno")).toBe("B");
    expect(iniciaisDe("  ")).toBe("?");
    expect(iniciaisDe(null)).toBe("?");
  });
});

// ---------------------------------------------------------------------------
// As rotas, com Auth, Storage e vínculos em memória
// ---------------------------------------------------------------------------

const vinculos = [
  { organization_id: ALFA, user_id: ANA, revoked_at: null },
  { organization_id: ALFA, user_id: BRUNO, revoked_at: null },
  { organization_id: BETA, user_id: BIA, revoked_at: null },
];
const metadata = new Map<string, Record<string, unknown>>();
const arquivos = new Map<string, Uint8Array>();
let sessao = { userId: ANA, orgId: ALFA };
const atualizarPerfil = vi.fn(async (dados: Record<string, unknown>) => {
  const atual = metadata.get(sessao.userId) ?? {};
  for (const [k, v] of Object.entries(dados)) {
    if (v === null) delete atual[k];
    else atual[k] = v;
  }
  metadata.set(sessao.userId, atual);
  return { error: null };
});

function vinculosDe() {
  const filtros: Array<(l: Record<string, unknown>) => boolean> = [];
  const b = {
    select: () => b,
    eq: (c: string, v: unknown) => (filtros.push((l) => l[c] === v), b),
    is: (c: string, v: unknown) => (filtros.push((l) => l[c] === v), b),
    maybeSingle: async () => ({ data: vinculos.find((l) => filtros.every((f) => f(l))) ?? null, error: null }),
  };
  return b;
}

vi.mock("@/lib/auth/require-role", () => ({
  requireRole: async () => ({
    ok: true,
    user: { id: sessao.userId, idioma: "pt-BR", full_name: "Pessoa" },
    org: { orgId: sessao.orgId, role: "agent" },
  }),
}));
vi.mock("@/lib/impersonate/support", () => ({ requireSupportWrite: async () => null }));
vi.mock("@/lib/audit", () => ({ audit: async () => undefined }));
vi.mock("@/lib/auth/cache-curto", () => ({ invalidarUsuario: () => undefined }));
vi.mock("@/lib/ai/dispatcher/rate-limit", () => ({ checkRateLimit: async () => ({ allowed: true }) }));
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({ auth: { updateUser: ({ data }: { data: Record<string, unknown> }) => atualizarPerfil(data) } }),
}));
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    from: () => vinculosDe(),
    auth: {
      admin: {
        getUserById: async (id: string) => ({ data: { user: { id, user_metadata: metadata.get(id) ?? {} } }, error: null }),
      },
    },
    storage: {
      from: () => ({
        upload: async (caminho: string, bytes: Uint8Array) => (arquivos.set(caminho, bytes), { error: null }),
        download: async (caminho: string) => {
          const bytes = arquivos.get(caminho);
          return bytes ? { data: new Blob([bytes as Uint8Array<ArrayBuffer>]), error: null } : { data: null, error: { message: "nada" } };
        },
        remove: async (caminhos: string[]) => (caminhos.forEach((c) => arquivos.delete(c)), { error: null }),
      }),
    },
  }),
}));

const fotoRota = await import("@/app/api/v1/equipe/pessoas/[id]/foto/route");
const perfilRota = await import("@/app/api/v1/perfil/foto/route");

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]);
const como = (userId: string, orgId: string) => {
  sessao = { userId, orgId };
};
const pedirFoto = (id: string) =>
  fotoRota.GET(new NextRequest(`http://teste.local/api/v1/equipe/pessoas/${id}/foto`), {
    params: Promise.resolve({ id }),
  });
function enviar(bytes: Uint8Array, tipo = "image/png") {
  const form = new FormData();
  form.append("file", new File([bytes as Uint8Array<ArrayBuffer>], "foto", { type: tipo }));
  return perfilRota.POST(new NextRequest("http://teste.local/api/v1/perfil/foto", { method: "POST", body: form }));
}

beforeEach(() => {
  metadata.clear();
  arquivos.clear();
  atualizarPerfil.mockClear();
});

describe("enviar e tirar a foto do perfil", () => {
  it("PNG de verdade sobe para a pasta da pessoa e o perfil guarda o caminho", async () => {
    como(ANA, ALFA);
    const r = await enviar(PNG);
    expect(r.status).toBe(200);
    const caminho = metadata.get(ANA)?.avatar_path as string;
    expect(fotoPertenceAPessoa(caminho, ANA)).toBe(true);
    expect(arquivos.has(caminho)).toBe(true);
    expect(((await r.json()) as { data: { avatar_url: string } }).data.avatar_url).toBe(enderecoDaFoto(ANA, caminho));

    // Trocar apaga a anterior, depois de gravar a nova.
    await enviar(PNG);
    const nova = metadata.get(ANA)?.avatar_path as string;
    expect(nova).not.toBe(caminho);
    expect(arquivos.has(caminho)).toBe(false);
    expect(arquivos.has(nova)).toBe(true);
  });

  it("⛔ o tipo sai dos bytes: SVG declarado como PNG é recusado", async () => {
    como(ANA, ALFA);
    const svg = new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg"><script>x</script></svg>');
    expect((await enviar(svg, "image/png")).status).toBe(415);
    expect(arquivos.size).toBe(0);
    expect(atualizarPerfil).not.toHaveBeenCalled();
  });

  it("⛔ acima de 2 MB é recusado", async () => {
    como(ANA, ALFA);
    const grande = new Uint8Array(2 * 1024 * 1024 + 10);
    grande.set(PNG);
    expect((await enviar(grande)).status).toBe(413);
  });

  it("tirar apaga o arquivo e limpa o caminho e o link antigo", async () => {
    como(ANA, ALFA);
    await enviar(PNG);
    const caminho = metadata.get(ANA)?.avatar_path as string;
    metadata.get(ANA)!.avatar_url = "https://x/y.png";
    const r = await perfilRota.DELETE(new NextRequest("http://teste.local/api/v1/perfil/foto", { method: "DELETE" }));
    expect(r.status).toBe(200);
    expect(metadata.get(ANA)).toEqual({});
    expect(arquivos.has(caminho)).toBe(false);
  });
});

describe("⛔ isolamento: a foto só sai para a mesma empresa", () => {
  it("o colega da Alfa vê; a Bia, da Beta, recebe 404", async () => {
    como(ANA, ALFA);
    await enviar(PNG);

    como(BRUNO, ALFA);
    const doColega = await pedirFoto(ANA);
    expect(doColega.status).toBe(200);
    expect(doColega.headers.get("content-type")).toBe("image/png");
    expect(doColega.headers.get("cache-control")).toContain("private");
    expect(new Uint8Array(await doColega.arrayBuffer())).toEqual(PNG);

    como(BIA, BETA);
    expect((await pedirFoto(ANA)).status).toBe(404);
  });

  it("a própria pessoa vê a sua; caminho alheio colado no perfil não serve a foto do outro", async () => {
    como(ANA, ALFA);
    await enviar(PNG);
    expect((await pedirFoto(ANA)).status).toBe(200);

    // O Bruno grava no próprio metadata o caminho da foto da Ana.
    metadata.set(BRUNO, { avatar_path: metadata.get(ANA)?.avatar_path });
    expect((await pedirFoto(BRUNO)).status).toBe(404);
    expect((await pedirFoto("nao-e-id")).status).toBe(404);
  });
});
