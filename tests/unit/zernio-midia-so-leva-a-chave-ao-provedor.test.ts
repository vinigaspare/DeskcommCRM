/**
 * A CHAVE DO CANAL INTERMEDIADO SÓ VAI PARA A API DO PRÓPRIO PROVEDOR.
 *
 * `fetchInboundMedia` busca o anexo pela URL gravada na mensagem. A guarda de
 * destino recusa endereço interno, mas um host público qualquer passava por
 * ela e recebia o `Authorization: Bearer` com a chave da conta. Agora a chave
 * só acompanha o pedido quando a URL tem a origem e o prefixo da base do
 * provedor; outro host público é buscado sem credencial nenhuma.
 *
 * A guarda de DNS é trocada por uma que aceita tudo: o que se mede aqui é o
 * cabeçalho que sai, não a resolução de nome (essa tem casos próprios em
 * `tests/unit/channel-adapter-zernio.test.ts`).
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

const fetchMock = vi.fn();
vi.stubGlobal("fetch", fetchMock);

vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => ({}) }));
vi.mock("@/lib/automation/outbound-ip", async (original) => ({
  ...(await original<Record<string, unknown>>()),
  assertDestinoResolvidoSeguro: async () => {},
}));

const credsRef: { current: unknown } = { current: null };
vi.mock("@/lib/channels/zernio/credentials", () => ({
  resolveZernioCreds: async () => credsRef.current,
  zernioCredsFromEnv: () => credsRef.current,
}));

import { zernioAdapter } from "@/lib/channels/adapters/zernio";

const ORG = "f4000000-0000-4000-8000-000000000001";
const CREDS = {
  accountId: "conta-ficticia",
  apiKey: "sk_ficticia",
  baseUrl: "https://zernio.com/api",
  source: "session" as const,
};

function respondeImagem() {
  fetchMock.mockResolvedValueOnce({
    ok: true,
    status: 200,
    arrayBuffer: async () => new ArrayBuffer(4),
    headers: new Headers({ "content-type": "image/png" }),
  });
}

const cabecalhosDaChamada = () =>
  ((fetchMock.mock.calls.at(-1)?.[1] ?? {}) as { headers?: Record<string, string> }).headers ?? {};

async function baixar(url: string) {
  return zernioAdapter.fetchInboundMedia!({ organizationId: ORG, sessionRef: CREDS.accountId, url });
}

beforeEach(() => {
  fetchMock.mockReset();
  credsRef.current = CREDS;
});

describe("fetchInboundMedia do canal intermediado", () => {
  it("leva a chave à API do provedor (guarda de vacuidade)", async () => {
    respondeImagem();
    await baixar("https://zernio.com/api/v1/media/abc123");
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(cabecalhosDaChamada()).toEqual({ Authorization: "Bearer sk_ficticia" });
  });

  it.each([
    ["outro host público", "https://arquivos.exemplo.com/api/v1/media/abc123"],
    ["subdomínio que imita o provedor", "https://zernio.com.exemplo.com/api/v1/media/abc123"],
    ["mesmo host em outra porta", "https://zernio.com:8443/api/v1/media/abc123"],
    ["mesmo host fora do prefixo da API", "https://zernio.com/outra-coisa/abc123"],
    ["prefixo parecido sem a barra", "https://zernio.com/apiextra/v1/media/abc123"],
  ])("não leva a chave a %s", async (_rotulo, url) => {
    respondeImagem();
    await baixar(url);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(String(fetchMock.mock.calls[0]?.[0])).toBe(url);
    expect(cabecalhosDaChamada()).not.toHaveProperty("Authorization");
    expect(JSON.stringify(fetchMock.mock.calls[0]?.[1] ?? {})).not.toContain("sk_ficticia");
  });

  it("a base trocada por variável de ambiente vira a nova régua", async () => {
    credsRef.current = { ...CREDS, baseUrl: "https://homologacao.zernio.test" };
    respondeImagem();
    await baixar("https://homologacao.zernio.test/v1/media/abc123");
    expect(cabecalhosDaChamada()).toEqual({ Authorization: "Bearer sk_ficticia" });

    respondeImagem();
    await baixar("https://zernio.com/api/v1/media/abc123");
    expect(cabecalhosDaChamada()).not.toHaveProperty("Authorization");
  });
});
