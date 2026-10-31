/**
 * Nautilus (9913): o Instagram por conexão direta. Prova as peças puras do
 * canal: o `state` assinado do login, a assinatura do webhook, o pedido
 * assinado da Meta, o "Verificar token", a leitura do conteúdo do Direct e o
 * registro do provider nas tabelas do canal.
 */
import { createHmac } from "node:crypto";
import { readFileSync } from "node:fs";

import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/env", () => ({
  env: {
    INTERNAL_SECRET: "segredo-interno-de-teste-com-tamanho",
    NEXT_PUBLIC_APP_URL: "http://localhost:3000",
    META_WEBHOOK_BASE_URL: "",
  },
}));
vi.mock("@/lib/instalacao/config", () => ({ valorDaInstalacao: vi.fn(async () => ({ valor: null, fonte: "ausente" })) }));

import {
  assinarEstado,
  assinaturaDoWebhookConfere,
  lerEstado,
  lerPedidoAssinado,
  tokenDeVerificacao,
  urlDoRetorno,
  urlDoWebhook,
} from "@/lib/channels/instagram/app";
import { tipoDoAnexo } from "@/lib/channels/instagram/adapter";
import { urlDeAutorizacao } from "@/lib/channels/instagram/api";
import { lerConteudo } from "@/lib/channels/instagram/entrada";
import { identidadeDoContato, idExternoDoInstagram } from "@/lib/channels/instagram/ids";
import { capabilitiesOf, PROVIDERS_DE_MENSAGEM } from "@/lib/channels/capabilities";
import { resolveSessionRef } from "@/lib/channels/session-ref";

describe("login do Instagram: state assinado", () => {
  const dados = { org: "org-1", usuario: "user-1", volta: "http://localhost:3000/app/settings/instagram" };

  it("volta o que foi assinado", () => {
    expect(lerEstado(assinarEstado(dados))).toMatchObject(dados);
  });

  it("recusa state adulterado", () => {
    const [corpo, assinatura] = assinarEstado(dados).split(".");
    const outro = Buffer.from(JSON.stringify({ ...dados, org: "org-2", exp: Date.now() + 60_000 })).toString("base64url");
    expect(lerEstado(`${outro}.${assinatura}`)).toBeNull();
    expect(lerEstado(`${corpo}.x${assinatura}`)).toBeNull();
    expect(lerEstado("lixo")).toBeNull();
  });

  it("recusa state vencido (15 min)", () => {
    const antigo = assinarEstado(dados, Date.now() - 16 * 60_000);
    expect(lerEstado(antigo)).toBeNull();
  });

  it("monta a autorização com as três permissões e o retorno da instalação", async () => {
    const u = new URL(urlDeAutorizacao("123", await urlDoRetorno(), "st"));
    expect(u.origin).toBe("https://www.instagram.com");
    expect(u.searchParams.get("redirect_uri")).toBe("http://localhost:3000/api/v1/canal-instagram/retorno");
    expect(u.searchParams.get("scope")).toBe(
      "instagram_business_basic,instagram_business_manage_messages,instagram_business_manage_comments",
    );
    expect(await urlDoWebhook()).toBe("http://localhost:3000/api/v1/webhooks/instagram");
  });
});

describe("webhook do Instagram", () => {
  const segredo = "chave-do-app-do-instagram";
  const corpo = JSON.stringify({ object: "instagram", entry: [] });
  const assinar = (c: string) => `sha256=${createHmac("sha256", segredo).update(c).digest("hex")}`;

  it("aceita a assinatura sobre o corpo cru", () => {
    expect(assinaturaDoWebhookConfere(corpo, assinar(corpo), segredo)).toBe(true);
  });

  it("recusa assinatura de outro corpo, de outra chave ou ausente", () => {
    expect(assinaturaDoWebhookConfere(`${corpo} `, assinar(corpo), segredo)).toBe(false);
    expect(assinaturaDoWebhookConfere(corpo, assinar(corpo), "outra-chave")).toBe(false);
    expect(assinaturaDoWebhookConfere(corpo, null, segredo)).toBe(false);
  });

  it("o verificar token é estável e tem 32 caracteres", () => {
    expect(tokenDeVerificacao()).toMatch(/^[0-9a-f]{32}$/);
    expect(tokenDeVerificacao()).toBe(tokenDeVerificacao());
  });

  it("lê o signed_request da Meta só com a chave certa", () => {
    // O id real tem 17 dígitos: passa do inteiro seguro e não pode ser arredondado.
    const carga = Buffer.from('{"user_id":17841400407562645,"algorithm":"HMAC-SHA256"}').toString("base64url");
    const assinatura = createHmac("sha256", segredo).update(carga).digest("base64url");
    expect(lerPedidoAssinado(`${assinatura}.${carga}`, segredo)).toEqual({ user_id: "17841400407562645" });
    expect(lerPedidoAssinado(`${assinatura}.${carga}`, "outra")).toBeNull();
  });
});

describe("conteúdo do Direct", () => {
  it("texto puro", () => {
    expect(lerConteudo({ mid: "m1", text: " oi " })).toEqual({ tipo: "text", texto: "oi", midia: null });
  });

  it("imagem vira mídia", () => {
    expect(lerConteudo({ mid: "m1", attachments: [{ type: "image", payload: { url: "https://cdn/x.jpg" } }] })).toEqual({
      tipo: "image",
      texto: "",
      midia: "https://cdn/x.jpg",
    });
  });

  it("resposta a story e menção ficam legíveis no texto", () => {
    expect(lerConteudo({ mid: "m1", text: "amei", reply_to: { story: { id: "s1", url: "u" } } }).texto).toBe(
      "[Respondeu ao story] amei",
    );
    expect(lerConteudo({ mid: "m1", attachments: [{ type: "story_mention", payload: { url: "https://cdn/s" } }] }).texto).toBe(
      "[Mencionou você no story]\nhttps://cdn/s",
    );
  });

  it("identidade do contato é por conta e o external_id é pelo mid", () => {
    expect(identidadeDoContato("178", "999")).toBe("instagram:178:999");
    expect(idExternoDoInstagram("aWdf")).toBe("instagram:aWdf");
  });

  it("anexo de saída pelo tipo do arquivo", () => {
    expect(tipoDoAnexo("image/png")).toBe("image");
    expect(tipoDoAnexo("audio/ogg")).toBe("audio");
    expect(tipoDoAnexo("application/pdf")).toBe("file");
  });
});

describe("provider instagram no canal", () => {
  it("manda mensagem, sem telefone, só na janela de 24 h", () => {
    expect(PROVIDERS_DE_MENSAGEM).toContain("instagram");
    expect(capabilitiesOf("instagram").freeformOutsideWindow).toBe(false);
    expect(capabilitiesOf("instagram").phonebook).toBe(false);
  });

  it("endereça pelo id da conta profissional", () => {
    expect(resolveSessionRef({ provider: "instagram", instagram_account_id: "178" })).toBe("178");
  });

  it("migration e baseline aceitam o provider com a conta obrigatória", () => {
    const migration = readFileSync("supabase/migrations/20261030220000_9913_canal_do_instagram.sql", "utf8");
    const baseline = readFileSync("supabase/baseline.sql", "utf8");
    for (const sql of [migration, baseline]) {
      expect(sql).toContain("'email'::text, 'instagram'::text]");
      expect(sql).toMatch(/provider = 'instagram'\s+and instagram_account_id\s+is not null/);
      expect(sql).toContain("channel_sessions_instagram_conta_ativa");
    }
  });
});

describe("modo de teste da IA por @ (9914)", async () => {
  const { aiAccessUpdateSchema, arrobaDoContato, arrobaPodeTestar, lerArrobasDeTeste, normalizarArroba } = await import(
    "@/lib/ai/elegibilidade/pre-go-live"
  );
  const { decidirElegibilidade, montarEstadoDeElegibilidade } = await import("@/lib/ai/elegibilidade/gate");

  const base = {
    orgStatus: "active",
    aiGate: "allowlist",
    aiGateMode: "pre_go_live",
    aiTestPhoneNumbers: [],
    contactPhoneNumber: null,
    forceHuman: false,
    aiOptOut: false,
    assigneeKind: null,
    botSilencedUntil: null,
    aiAuthorizedAt: null,
    agora: new Date(),
    ttlMs: 1000,
  };

  it("normaliza o @ e recusa o que não é @ do Instagram", () => {
    expect(normalizarArroba(" @InstaDaCarol.Alves ")).toBe("instadacarol.alves");
    const ok = aiAccessUpdateSchema.safeParse({ mode: "pre_go_live", test_phone_numbers: [], test_handles: ["@Carol", "carol"] });
    expect(ok.success && ok.data.test_handles).toEqual(["carol"]);
    expect(aiAccessUpdateSchema.safeParse({ mode: "pre_go_live", test_phone_numbers: [], test_handles: ["não vale"] }).success).toBe(false);
  });

  it("lê o @ do contato do Instagram e compara com a lista", () => {
    const arroba = arrobaDoContato({ instagram: { usuario: "InstaDaCarolAlves" } });
    expect(arroba).toBe("instadacarolalves");
    expect(arrobaPodeTestar(arroba, lerArrobasDeTeste({ ai_test_handles: ["instadacarolalves"] }))).toBe(true);
    expect(arrobaPodeTestar(null, ["instadacarolalves"])).toBe(false);
    expect(arrobaDoContato({})).toBeNull();
  });

  it("no modo de teste, só o @ da lista passa; outro @ fica fora", () => {
    const dentro = decidirElegibilidade(
      montarEstadoDeElegibilidade({ ...base, aiTestHandles: ["instadacarolalves"], contactHandle: "instadacarolalves" }),
    );
    expect(dentro).toMatchObject({ permite: true, motivo: "numero_de_teste" });
    const fora = decidirElegibilidade(
      montarEstadoDeElegibilidade({ ...base, aiTestHandles: ["instadacarolalves"], contactHandle: "outra.pessoa" }),
    );
    expect(fora).toMatchObject({ permite: false, motivo: "fora_da_lista_de_teste" });
    const semLista = decidirElegibilidade(montarEstadoDeElegibilidade({ ...base, contactHandle: "instadacarolalves" }));
    expect(semLista.permite).toBe(false);
  });

  it("a migration grava a lista de forma atômica e só para a service_role", () => {
    const sql = readFileSync("supabase/migrations/20261030230000_9914_ia_teste_por_arroba.sql", "utf8");
    expect(sql).toContain("'{ai_test_handles}'");
    expect(sql).toMatch(/grant execute on function public\.fn_configurar_handles_de_teste_canal\(uuid, uuid, text\[\]\)\s+to service_role/);
    expect(readFileSync("supabase/baseline.sql", "utf8")).toContain("fn_configurar_handles_de_teste_canal");
  });
});
