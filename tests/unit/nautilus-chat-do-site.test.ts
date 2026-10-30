// @vitest-environment node
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import { isPublicPath } from "@/lib/auth/public-paths";
import { capabilitiesOf, CHANNEL_PROVIDER_SITE, PROVIDERS_DE_MENSAGEM, PROVIDERS_DE_TELEFONE } from "@/lib/channels/capabilities";
import { CANAIS_DE_CONVERSA } from "@/lib/channels/canais-de-conversa";
import { getAdapter } from "@/lib/channels";
import { origemDoNegocioPeloCanal } from "@/lib/channels/origem-do-negocio";
import { channelBrand } from "@/lib/channels/presentation";
import { resolveSessionRef } from "@/lib/channels/session-ref";
import {
  CONFIG_PADRAO,
  formularioSchema,
  hashDoSegredo,
  lerConfigDoSite,
} from "@/lib/channels/site/visitante";

/**
 * Nautilus: o chat do site. Canal novo `site`: o visitante conversa num widget e
 * a conversa cai na Inbox. Aqui fica o que se prova sem banco; a ida e volta da
 * mensagem foi provada no servidor de teste.
 */

describe("o canal site no vocabulário de canais", () => {
  it("é canal de mensagem, de conversa, e não alcança telefone", () => {
    expect(PROVIDERS_DE_MENSAGEM).toContain(CHANNEL_PROVIDER_SITE);
    expect(PROVIDERS_DE_TELEFONE as readonly string[]).not.toContain(CHANNEL_PROVIDER_SITE);
    expect(CANAIS_DE_CONVERSA).toContain("site");
  });

  it("manda texto livre a qualquer hora, sem modelo e sem risco de banimento", () => {
    const c = capabilitiesOf(CHANNEL_PROVIDER_SITE);
    expect(c.freeformOutsideWindow).toBe(true);
    expect(c.requiresTemplates).toBe(false);
    expect(c.banRisk).toBe(false);
    expect(c.groups).toBe("none");
  });

  it("tem marca, referência de sessão e origem de negócio próprias", () => {
    expect(channelBrand({ provider: "site" })).toBe("site");
    expect(resolveSessionRef({ provider: "site" })).toBe("site");
    expect(origemDoNegocioPeloCanal("site")).toMatchObject({ source: "site", rotulo: "Chat do site" });
  });
});

describe("o adaptador do site", () => {
  it("confirma o envio com um id próprio, sem transporte (o widget busca)", async () => {
    const a = getAdapter(CHANNEL_PROVIDER_SITE);
    expect(a.isConfigured()).toBe(true);
    expect(a.resolveRecipient({ isGroup: false } as never)).not.toBeNull();
    expect(a.resolveRecipient({ isGroup: true } as never)).toBeNull();
    let conferiu = false;
    const r = await a.send({ beforeSend: async () => void (conferiu = true) } as never);
    expect(conferiu).toBe(true);
    expect(r.externalId).toMatch(/^site:[0-9a-f-]{36}$/);
  });
});

describe("configuração e formulário", () => {
  it("aparência quebrada no banco volta ao padrão", () => {
    expect(lerConfigDoSite(null)).toEqual(CONFIG_PADRAO);
    expect(lerConfigDoSite({ site: { titulo: "x", boasVindas: "y", cor: "azul" } })).toEqual(CONFIG_PADRAO);
    expect(lerConfigDoSite({ site: { titulo: "Oi", boasVindas: "Fale", cor: "#112233" } })).toEqual({
      titulo: "Oi",
      boasVindas: "Fale",
      cor: "#112233",
    });
  });

  it("os textos padrão do widget seguem o estilo do WhatsApp: sem ponto final", () => {
    expect(CONFIG_PADRAO.boasVindas.endsWith(".")).toBe(false);
  });

  it("⛔ o formulário exige nome e telefone; e-mail é opcional mas válido", () => {
    expect(formularioSchema.safeParse({ nome: "Ana", telefone: "(11) 99999-8888" }).success).toBe(true);
    expect(formularioSchema.safeParse({ nome: "Ana", telefone: "(11) 99999-8888", email: "" }).success).toBe(true);
    expect(formularioSchema.safeParse({ nome: "", telefone: "11999998888" }).success).toBe(false);
    expect(formularioSchema.safeParse({ nome: "Ana", telefone: "123" }).success).toBe(false);
    expect(formularioSchema.safeParse({ nome: "Ana", telefone: "11999998888", email: "nao-e-email" }).success).toBe(false);
  });

  it("o segredo do navegador só é gravado como hash", () => {
    expect(hashDoSegredo("abc")).toMatch(/^[0-9a-f]{64}$/);
    expect(hashDoSegredo("abc")).not.toContain("abc");
  });
});

describe("o que é público", () => {
  it("as rotas do widget (webhooks) e a página de teste, e nada mais", () => {
    expect(isPublicPath("/api/v1/webhooks/site/abc123abc123/mensagens")).toBe(true);
    expect(isPublicPath("/site-chat/teste.html")).toBe(true);
    expect(isPublicPath("/api/v1/chat-do-site")).toBe(false);
    expect(isPublicPath("/app/settings/chat-do-site")).toBe(false);
  });
});

describe("o banco: migration 9904 × baseline", () => {
  const raiz = join(__dirname, "..", "..");
  const migration = readFileSync(join(raiz, "supabase/migrations/20261030020000_9904_chat_do_site.sql"), "utf8");
  const baseline = readFileSync(join(raiz, "supabase/baseline.sql"), "utf8");

  it("a tabela de visitantes está no baseline, sem diferença", () => {
    const tabela = migration.slice(migration.indexOf("create table if not exists public.site_chat_visitors"));
    expect(baseline.includes(tabela)).toBe(true);
  });

  it("os três CHECKs aceitam site no bloco único do baseline", () => {
    expect(baseline).toContain("'datafy'::text, 'site'::text]");
    expect(baseline).toContain("(provider = 'site')");
    expect(baseline).toContain("check (channel in ('whatsapp', 'instagram', 'facebook', 'site'))");
  });
});
