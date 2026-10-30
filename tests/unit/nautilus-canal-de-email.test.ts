// @vitest-environment node
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import { capabilitiesOf, CHANNEL_PROVIDER_EMAIL, PROVIDERS_DE_MENSAGEM, PROVIDERS_DE_TELEFONE } from "@/lib/channels/capabilities";
import { CANAIS_DE_CONVERSA } from "@/lib/channels/canais-de-conversa";
import { assuntoDaResposta } from "@/lib/channels/email/adapter";
import { conexaoSchema, lerConfigDaCaixa, MODELOS_DE_CAIXA } from "@/lib/channels/email/caixa";
import { ehEmailAutomatico, textoNovoDoEmail } from "@/lib/channels/email/entrada";
import { getAdapter } from "@/lib/channels";
import { origemDoNegocioPeloCanal } from "@/lib/channels/origem-do-negocio";
import { channelBrand } from "@/lib/channels/presentation";
import { resolveSessionRef } from "@/lib/channels/session-ref";

/**
 * Nautilus: o e-mail como canal, pela caixa da empresa (IMAP para ler, SMTP para
 * responder). Aqui o que se prova sem caixa de verdade.
 */

describe("o canal email no vocabulário de canais", () => {
  it("é canal de mensagem e de conversa, e não alcança telefone", () => {
    expect(PROVIDERS_DE_MENSAGEM).toContain(CHANNEL_PROVIDER_EMAIL);
    expect(PROVIDERS_DE_TELEFONE as readonly string[]).not.toContain(CHANNEL_PROVIDER_EMAIL);
    expect(CANAIS_DE_CONVERSA).toContain("email");
    expect(capabilitiesOf(CHANNEL_PROVIDER_EMAIL).freeformOutsideWindow).toBe(true);
  });

  it("endereça pelo endereço da caixa e tem marca e origem próprias", () => {
    expect(resolveSessionRef({ provider: "email", email_address: "contato@empresa.com" })).toBe("contato@empresa.com");
    expect(channelBrand({ provider: "email" })).toBe("email");
    expect(origemDoNegocioPeloCanal("email")).toMatchObject({ source: "email", rotulo: "E-mail" });
  });

  it("o destinatário é o fio da conversa (o endereço do cliente)", () => {
    const a = getAdapter(CHANNEL_PROVIDER_EMAIL);
    expect(a.resolveRecipient({ isGroup: false } as never)).toBe("provider-thread");
    expect(a.resolveRecipient({ isGroup: true } as never)).toBeNull();
  });
});

describe("o texto novo de uma resposta", () => {
  it("corta o histórico citado em português e em inglês", () => {
    expect(
      textoNovoDoEmail("Quero marcar para sexta\n\nEm qui., 29 de out. de 2026 às 10:00, Clínica <c@x.com> escreveu:\n> Oi\n> tudo bem?"),
    ).toBe("Quero marcar para sexta");
    expect(textoNovoDoEmail("Sounds good\nOn Thu, Oct 29, 2026 at 10:00 AM Clinic wrote:\n> hi")).toBe("Sounds good");
    expect(textoNovoDoEmail("Ok\n-----Original Message-----\nDe: x@y.com")).toBe("Ok");
  });

  it("tira linha citada solta e mantém o resto", () => {
    expect(textoNovoDoEmail("> citado\nTexto novo\n\n\n\nAssinatura")).toBe("Texto novo\n\nAssinatura");
  });
});

describe("e-mail automático não vira conversa", () => {
  const h = (pares: Record<string, string>) => ({ headers: new Map(Object.entries(pares)) }) as never;
  it("auto-submitted e precedence de lista ou automático são pulados", () => {
    expect(ehEmailAutomatico(h({ "auto-submitted": "auto-replied" }))).toBe(true);
    expect(ehEmailAutomatico(h({ precedence: "bulk" }))).toBe(true);
    expect(ehEmailAutomatico(h({ "x-autoreply": "yes" }))).toBe(true);
  });
  it("newsletter e lista (List-Unsubscribe, List-Id) são pulados", () => {
    expect(ehEmailAutomatico(h({ "list-unsubscribe": "<https://x/sair>" }))).toBe(true);
    expect(ehEmailAutomatico(h({ "list-id": "<turma.exemplo.com>" }))).toBe(true);
  });
  it("disparo por plataforma é pulado: o alerta de lead pelo Resend chega com Feedback-ID e X-SES-Outgoing", () => {
    expect(ehEmailAutomatico(h({ "feedback-id": ":1.sa-east-1.abc:AmazonSES" }))).toBe(true);
    expect(ehEmailAutomatico(h({ "x-ses-outgoing": "2026.10.30-23.249.215.54" }))).toBe(true);
    expect(ehEmailAutomatico(h({ "x-sg-eid": "abc" }))).toBe(true);
  });
  it("remetente não responda é pulado", () => {
    expect(ehEmailAutomatico(h({}), "noreply@banco.com")).toBe(true);
    expect(ehEmailAutomatico(h({}), "no-reply@hotmart.com")).toBe(true);
    expect(ehEmailAutomatico(h({}), "nao-responda@loja.com.br")).toBe(true);
    expect(ehEmailAutomatico(h({}), "mailer-daemon@googlemail.com")).toBe(true);
    expect(ehEmailAutomatico(h({}), "notifications@github.com")).toBe(true);
  });
  it("⛔ CONTROLE: e-mail de gente passa", () => {
    expect(ehEmailAutomatico(h({ "auto-submitted": "no" }), "cliente@gmail.com")).toBe(false);
    expect(ehEmailAutomatico(h({}), "vinicius.gasparetto@v4company.com")).toBe(false);
    expect(ehEmailAutomatico(h({}), "noreen@empresa.com")).toBe(false);
    expect(ehEmailAutomatico(h({}), "alertacompras@empresa.com")).toBe(false);
    expect(ehEmailAutomatico(h({}))).toBe(false);
  });
});

describe("o assunto da resposta", () => {
  it("põe Re: uma vez só, e tem um padrão sem assunto", () => {
    expect(assuntoDaResposta("Orçamento")).toBe("Re: Orçamento");
    expect(assuntoDaResposta("RE: Orçamento")).toBe("RE: Orçamento");
    expect(assuntoDaResposta(null)).toBe("Atendimento");
  });
});

describe("a conexão da caixa", () => {
  it("os modelos têm IMAP e SMTP com TLS nas portas padrão", () => {
    for (const m of Object.values(MODELOS_DE_CAIXA)) {
      expect(m.imapPort).toBe(993);
      expect([465, 587]).toContain(m.smtpPort);
    }
  });

  it("⛔ o cadastro recusa endereço e servidor inválidos", () => {
    const ok = {
      endereco: "Contato@Empresa.com",
      nome: "Empresa",
      senha: "abcd efgh ijkl mnop",
      imapHost: "imap.gmail.com",
      imapPort: 993,
      smtpHost: "smtp.gmail.com",
      smtpPort: 465,
    };
    expect(conexaoSchema.parse(ok).endereco).toBe("contato@empresa.com");
    expect(conexaoSchema.safeParse({ ...ok, endereco: "sem-arroba" }).success).toBe(false);
    expect(conexaoSchema.safeParse({ ...ok, imapHost: "imap gmail" }).success).toBe(false);
  });

  it("config quebrada no banco é lida como caixa não configurada", () => {
    expect(lerConfigDaCaixa({ email: { nome: "x" } })).toBeNull();
    expect(lerConfigDaCaixa(null)).toBeNull();
  });
});

describe("o banco: migration 9905 × baseline", () => {
  const baseline = readFileSync(join(__dirname, "..", "..", "supabase/baseline.sql"), "utf8");
  it("as colunas vêm antes do CHECK de referência que as usa", () => {
    const colunas = baseline.indexOf("add column if not exists email_address text");
    const check = baseline.indexOf("(provider = 'email'      and email_address         is not null)");
    expect(colunas).toBeGreaterThan(0);
    expect(check).toBeGreaterThan(colunas);
  });
  it("os três CHECKs aceitam email no bloco único", () => {
    expect(baseline).toContain("'site'::text, 'email'::text]");
    expect(baseline).toContain("check (channel in ('whatsapp', 'instagram', 'facebook', 'site', 'email'))");
  });
});
