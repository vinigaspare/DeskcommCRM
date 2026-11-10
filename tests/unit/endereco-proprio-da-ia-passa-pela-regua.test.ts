/**
 * O ENDEREÇO PRÓPRIO DE UM PONTO DE IA PASSA PELA RÉGUA DE DESTINO.
 *
 * O painel de provedores deixa a empresa apontar OpenRouter, DeepSeek e Requesty
 * para um endereço próprio (`ai_purpose_bindings.base_url`). Quem chama esse
 * endereço é o servidor, com a chave da empresa. O provedor personalizado já
 * passava pela régua de destino de organização; os três vizinhos, não.
 *
 * O que se mede é COMPORTAMENTO: com endereço interno, o `fetch` não é chamado
 * (a chave não sai); sem endereço próprio, a chamada vai ao endpoint de sempre.
 * O DNS é dublado: nenhum caso depende da rede de quem roda.
 */
import { generateText, type LanguageModel } from "ai";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const dns = vi.hoisted(() => ({
  mapa: { "virou-interno.exemplo": "10.0.0.7", "servico-do-compose": "172.18.0.5" } as Record<string, string>,
}));
vi.mock("node:dns/promises", () => {
  const lookup = vi.fn(async (nome: string) => [{ address: dns.mapa[nome] ?? "93.184.216.34", family: 4 }]);
  return { lookup, default: { lookup } };
});

const binding = vi.hoisted(() => ({ provider: "openrouter", base_url: null as string | null }));
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    from: (tabela: string) => {
      const linha =
        tabela === "ai_purpose_bindings"
          ? { provider: binding.provider, credential_id: "cred-1", model_id: "modelo-x", base_url: binding.base_url }
          : tabela === "platform_settings"
            ? null
            : { api_key_encrypted: "x", api_key_iv: "y", api_key_tag: "z" };
      const chain = {
        select: () => chain,
        eq: () => chain,
        not: () => chain,
        maybeSingle: async () => ({ data: linha, error: null }),
      };
      return chain;
    },
  }),
}));
vi.mock("@/lib/crypto/aes_gcm", () => ({
  decryptKey: () => "chave-ficticia-da-empresa",
  byteaToBuffer: (v: unknown) => v,
}));

let destinos: string[];
let fetchOriginal: typeof globalThis.fetch;

beforeEach(() => {
  destinos = [];
  fetchOriginal = globalThis.fetch;
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const url = typeof input === "string" || input instanceof URL ? String(input) : input.url;
    destinos.push(new URL(url).host);
    return new Response("{}", { status: 200, headers: { "content-type": "application/json" } });
  }) as typeof globalThis.fetch;
});

afterEach(() => {
  globalThis.fetch = fetchOriginal;
  binding.provider = "openrouter";
  binding.base_url = null;
});

async function chamar(model: LanguageModel): Promise<string[]> {
  try {
    await generateText({ model, prompt: "oi", maxRetries: 0 });
  } catch {
    // O dublê não imita o formato do provedor; o que importa é o destino.
  }
  return destinos;
}

const INTERNOS = [
  ["loopback", "http://127.0.0.1:9/v1"],
  ["metadado de nuvem", "http://169.254.169.254/v1"],
  ["nome que resolve para rede privada", "https://virou-interno.exemplo/v1"],
  ["serviço do compose", "http://servico-do-compose:8080/v1"],
] as const;

describe("turno do agente (registry de produção)", () => {
  for (const provedor of ["openrouter", "deepseek", "requesty"] as const) {
    it.each(INTERNOS)(`${provedor}: recusa %s sem chamar o fetch`, async (_rotulo, endereco) => {
      const { createDefaultRegistry } = await import("@/lib/agent-engine/edge/llm/providers");
      const model = createDefaultRegistry()[provedor]!("sk-ficticia", "modelo-x", endereco);
      expect(await chamar(model)).toEqual([]);
    });

    it(`${provedor}: endereço público próprio segue funcionando`, async () => {
      const { createDefaultRegistry } = await import("@/lib/agent-engine/edge/llm/providers");
      const model = createDefaultRegistry()[provedor]!("sk-ficticia", "modelo-x", "https://gateway.exemplo/v1");
      expect(await chamar(model)).toEqual(["gateway.exemplo"]);
    });

    it(`${provedor}: sem endereço próprio vai ao endpoint de sempre (guarda de vacuidade)`, async () => {
      const { createDefaultRegistry } = await import("@/lib/agent-engine/edge/llm/providers");
      const model = createDefaultRegistry()[provedor]!("sk-ficticia", "modelo-x");
      const saida = await chamar(model);
      expect(saida).toHaveLength(1);
      expect(saida[0]).not.toBe("127.0.0.1:9");
    });
  }
});

describe("pontos de IA nos workers (gateway-binding)", () => {
  for (const provedor of ["openrouter", "deepseek", "requesty"] as const) {
    it(`${provedor}: endereço interno do ponto não recebe a chamada`, async () => {
      binding.provider = provedor;
      binding.base_url = "http://10.0.0.7/v1";
      const { resolverModeloDoPonto } = await import("@/lib/ai/gateway-binding");
      const r = await resolverModeloDoPonto(
        "sentiment_classify",
        "fc000000-0000-4000-8000-000000000001",
        "anthropic/claude-haiku-4-5",
      );
      expect(r?.origem).toBe("binding");
      expect(await chamar(r!.model)).toEqual([]);
    });
  }

  it("endereço público do ponto segue funcionando", async () => {
    binding.provider = "openrouter";
    binding.base_url = "https://gateway.exemplo/v1";
    const { resolverModeloDoPonto } = await import("@/lib/ai/gateway-binding");
    const r = await resolverModeloDoPonto(
      "sentiment_classify",
      "fc000000-0000-4000-8000-000000000001",
      "anthropic/claude-haiku-4-5",
    );
    expect(await chamar(r!.model)).toEqual(["gateway.exemplo"]);
  });
});

describe("transcrição pela conta OpenRouter da conversa", () => {
  it("com endereço próprio interno, o áudio e a chave não saem", async () => {
    const { decidirTranscricao } = await import("@/lib/messaging/media/escada-de-transcricao");
    const decisao = await decidirTranscricao({
      conversa: {
        provider: "openrouter",
        apiKey: "sk-ficticia",
        modelId: "google/gemini-2.5-flash",
        baseUrl: "http://169.254.169.254/v1",
      },
      chaveOpenai: async () => null,
    });
    await expect(decisao.transcriber!.transcribe(Buffer.from("ogg"), "audio/ogg")).rejects.toThrow();
    expect(destinos).toEqual([]);
  });
});
