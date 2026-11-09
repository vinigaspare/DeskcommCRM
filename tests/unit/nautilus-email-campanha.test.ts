// @vitest-environment node
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { beforeEach, describe, expect, it, vi } from "vitest";

// O hash do descadastro usa a chave da instalação, e `lib/env.ts` lê o processo no
// carregamento do módulo.
vi.hoisted(() => {
  process.env.AI_CRED_AES_KEY ??= "iBc1Z2gYaAH4rEHs1dHQ2dvNQ6t4OfrdE1/Y6OSvtZY=";
});

/**
 * Nautilus (migration 9912): a campanha de e-mail pelo Resend da plataforma.
 * Link de descadastro, editor e HTML, quem recebe, eventos do webhook, o lote
 * do Resend, os validadores da campanha e as rotas públicas.
 */

const resendMock = vi.hoisted(() => ({
  batchSend: vi.fn(),
  instalacao: { RESEND_API_KEY: "re_teste" as string | null },
}));

vi.mock("@/lib/instalacao/config", () => ({
  valorDaInstalacao: async (chave: string) => ({
    valor: (resendMock.instalacao as Record<string, string | null>)[chave] ?? null,
    fonte: "banco",
  }),
}));

vi.mock("resend", () => ({
  Resend: class {
    batch = { send: resendMock.batchSend };
  },
}));

import { classificarAudiencia, motivoParaExcluir, type CandidatoDaAudiencia } from "@/lib/campanhas/elegibilidade";
import { criarCampanhaSchema } from "@/lib/campanhas/schemas";
import { isPublicPath } from "@/lib/auth/public-paths";
import {
  comRodapeNoHtml,
  marcacaoParaHtml,
  marcacaoParaTexto,
  montarEmail,
  urlSegura,
} from "@/lib/email-marketing/conteudo";
import {
  hashDoEmail,
  lerTokenDeDescadastro,
  mascararEmail,
  tokenDeDescadastro,
} from "@/lib/email-marketing/descadastro";
import { aplicarEvento } from "@/lib/email-marketing/eventos";
import { enviarLote, ResendNaoConfigurado } from "@/lib/email-marketing/resend";
import { normalizarDominio } from "@/lib/email-marketing/dominios";

const SEGREDO = "segredo-de-teste-com-mais-de-16";
const ORG = "11111111-1111-4111-8111-111111111111";
const CAMPANHA = "22222222-2222-4222-8222-222222222222";
const QUANDO = { agora: new Date("2026-10-30T12:00:00Z"), fuso: "America/Sao_Paulo" };

describe("o link de descadastro", () => {
  it("ida e volta: a empresa, o e-mail (em minúsculas) e a campanha", () => {
    const token = tokenDeDescadastro({ organizationId: ORG, email: " Maria@Gmail.com ", campaignId: CAMPANHA }, SEGREDO);
    expect(lerTokenDeDescadastro(token, SEGREDO)).toEqual({
      organizationId: ORG,
      email: "maria@gmail.com",
      campaignId: CAMPANHA,
    });
  });

  it("⛔ token mexido, de outro segredo ou malformado não vale", () => {
    const token = tokenDeDescadastro({ organizationId: ORG, email: "maria@gmail.com", campaignId: null }, SEGREDO);
    const [corpo, assinatura] = token.split(".");
    const outroCorpo = Buffer.from(
      JSON.stringify({ o: ORG, e: "outra@gmail.com", c: null }),
      "utf8",
    ).toString("base64url");
    expect(lerTokenDeDescadastro(`${outroCorpo}.${assinatura}`, SEGREDO)).toBeNull();
    expect(lerTokenDeDescadastro(token, "outro-segredo-com-mais-de-16")).toBeNull();
    expect(lerTokenDeDescadastro(`${corpo}`, SEGREDO)).toBeNull();
    expect(lerTokenDeDescadastro("lixo.lixo.lixo", SEGREDO)).toBeNull();
  });

  it("⛔ segredo curto não assina", () => {
    expect(() => tokenDeDescadastro({ organizationId: ORG, email: "a@b.co", campaignId: null }, "curto")).toThrow();
  });

  it("guarda o hash e mostra só o começo e o domínio", () => {
    expect(hashDoEmail(ORG, "Maria@Gmail.com ")).toBe(hashDoEmail(ORG, "maria@gmail.com"));
    expect(hashDoEmail(ORG, "maria@gmail.com")).toMatch(/^h1:[0-9a-f]{64}$/);
    expect(mascararEmail("maria@gmail.com")).toBe("m…@gmail.com");
  });
});

describe("o editor simples", () => {
  it("negrito, link, imagem e botão viram HTML de e-mail", () => {
    const html = marcacaoParaHtml(
      "Oi **Maria**, veja [o site](https://exemplo.com.br?a=1&b=2)\n\n![logo](https://exemplo.com.br/l.png)\n[[Quero saber | https://exemplo.com.br/oferta]]",
    );
    expect(html).toContain("<strong>Maria</strong>");
    expect(html).toContain('href="https://exemplo.com.br?a=1&amp;b=2"');
    expect(html).toContain('<img src="https://exemplo.com.br/l.png" alt="logo"');
    expect(html).toContain('href="https://exemplo.com.br/oferta"');
    expect(html).toContain(">Quero saber</a>");
  });

  it("⛔ o que a pessoa digita nunca vira tag, e link sem http(s) não vira link", () => {
    const html = marcacaoParaHtml('<script>alert(1)</script> [clique](javascript:alert(1))\n[[Botão | javascript:x]]');
    expect(html).not.toContain("<script>");
    expect(html).toContain("&lt;script&gt;");
    expect(html).not.toContain('href="javascript');
    expect(urlSegura("javascript:alert(1)")).toBeNull();
    expect(urlSegura("mailto:a@b.co")).toBe("mailto:a@b.co");
  });

  it("a versão só texto mostra o endereço dos links e botões", () => {
    expect(marcacaoParaTexto("Veja [o site](https://x.com)\n[[Comprar | https://x.com/c]]")).toBe(
      "Veja o site (https://x.com)\nComprar: https://x.com/c",
    );
  });
});

describe("o e-mail montado", () => {
  const marca = { nome: "Empresa Alfa" };

  it("simples: variável preenchida, pré-cabeçalho escondido e link de descadastro no rodapé", () => {
    const m = montarEmail({
      campanha: { formato: "simples", assunto: "{{primeiro_nome}}, novidade", preCabecalho: "Só hoje", texto: "Olá {{primeiro_nome}}" },
      valores: { nome: "Maria Silva" },
      marca,
      linkDescadastro: "https://crm.exemplo.com/descadastro/abc",
      quando: QUANDO,
    });
    expect(m.assunto).toBe("Maria, novidade");
    expect(m.faltando).toEqual([]);
    expect(m.html).toContain("Olá Maria");
    expect(m.html).toContain("Só hoje");
    expect(m.html).toContain('href="https://crm.exemplo.com/descadastro/abc"');
    expect(m.texto).toContain("Não quero mais receber: https://crm.exemplo.com/descadastro/abc");
  });

  it("HTML colado: rodapé antes do </body> e valor da variável escapado", () => {
    const m = montarEmail({
      campanha: { formato: "html", assunto: "Oi", html: "<html><body><p>Oi {{nome}}</p></body></html>" },
      valores: { nome: "<b>Maria</b>" },
      marca,
      linkDescadastro: "https://x/d",
      quando: QUANDO,
    });
    expect(m.html).toContain("Oi &lt;b&gt;Maria&lt;/b&gt;");
    expect(m.html.indexOf("Não quero mais receber")).toBeLessThan(m.html.indexOf("</body>"));
    expect(comRodapeNoHtml("<p>sem body</p>", marca, "https://x/d")).toMatch(/<p>sem body<\/p><div/);
  });

  it("⛔ variável sem dado aparece em `faltando` (a pessoa sai da lista)", () => {
    const m = montarEmail({
      campanha: { formato: "simples", assunto: "Oi {{primeiro_nome}}", texto: "x" },
      valores: { nome: null },
      marca,
      linkDescadastro: "https://x/d",
      quando: QUANDO,
    });
    expect(m.faltando).toContain("primeiro_nome");
  });
});

describe("quem recebe a campanha de e-mail", () => {
  const base = { telefone: null, bloqueado: false, pessoal: false, anonimizado: false, recusouMarketing: false, nome: "Maria" };
  const candidato = (contactId: string, email: string | null): CandidatoDaAudiencia => ({ ...base, contactId, email });

  it("sem e-mail ou e-mail fora do formato fica de fora; telefone não importa", () => {
    expect(motivoParaExcluir(candidato("a", null), "email")).toBe("sem_email");
    expect(motivoParaExcluir(candidato("a", "maria@"), "email")).toBe("email_invalido");
    expect(motivoParaExcluir(candidato("a", "maria@gmail.com"), "email")).toBeNull();
    // ⛔ CONTROLE: no WhatsApp, o mesmo contato sai por falta de telefone.
    expect(motivoParaExcluir(candidato("a", "maria@gmail.com"))).toBe("sem_telefone");
  });

  it("descadastrado sai com o motivo próprio, e o mesmo e-mail em dois contatos sai uma vez só", () => {
    const linhas = classificarAudiencia(
      [candidato("a", "Maria@Gmail.com"), candidato("b", "maria@gmail.com"), candidato("c", "joao@gmail.com")],
      {
        excluidosAMao: new Set(),
        jaEmCampanha: new Set(),
        suprimidos: new Set([hashDoEmail(ORG, "joao@gmail.com")]),
        hashDoEndereco: (e: string) => hashDoEmail(ORG, e),
        canal: "email",
        renderizar: () => ({ texto: "x", faltando: [] }),
      },
    );
    expect(linhas.map((l) => [l.candidato.contactId, l.elegivel, l.motivo])).toEqual([
      ["a", true, null],
      ["b", false, "duplicado"],
      ["c", false, "descadastrado_do_email"],
    ]);
  });
});

/** Um banco de mentira do tamanho do que `aplicarEvento` usa. */
function bancoDeTeste(destinatario: Record<string, unknown> | null) {
  const atualizacoes: Array<Record<string, unknown>> = [];
  const descadastros: Array<Record<string, unknown>> = [];
  const admin = {
    from(tabela: string) {
      const q: Record<string, unknown> = {};
      q.select = () => q;
      q.eq = () => q;
      q.is = () => q;
      q.maybeSingle = async () => ({ data: tabela === "campaign_recipients" ? destinatario : null });
      q.update = (mudanca: Record<string, unknown>) => {
        atualizacoes.push(mudanca);
        const u: Record<string, unknown> = {};
        u.eq = () => u;
        u.is = () => u;
        u.then = (ok: (v: unknown) => void) => ok({ error: null });
        return u;
      };
      q.upsert = async (linha: Record<string, unknown>) => {
        descadastros.push(linha);
        return { error: null };
      };
      return q;
    },
  };
  return { admin: admin as never, atualizacoes, descadastros };
}

describe("os eventos do Resend", () => {
  const linha = (extra: Record<string, unknown> = {}) => ({
    id: "r1",
    organization_id: ORG,
    campaign_id: CAMPANHA,
    recipient_address: "maria@gmail.com",
    status: "sent",
    delivered_at: null,
    read_at: null,
    clicked_at: null,
    bounced_at: null,
    complained_at: null,
    ...extra,
  });

  it("entregue e aberto viram data e status", async () => {
    const b = bancoDeTeste(linha());
    expect(await aplicarEvento(b.admin, { type: "email.delivered", created_at: "t1", data: { email_id: "e1" } })).toBe("aplicado");
    expect(b.atualizacoes[0]).toEqual({ delivered_at: "t1", status: "delivered" });
    const b2 = bancoDeTeste(linha({ status: "delivered", delivered_at: "t1" }));
    await aplicarEvento(b2.admin, { type: "email.opened", created_at: "t2", data: { email_id: "e1" } });
    expect(b2.atualizacoes[0]).toEqual({ read_at: "t2", status: "read" });
  });

  it("⛔ status não volta: entregue depois de aberto só grava a data", async () => {
    const b = bancoDeTeste(linha({ status: "read", read_at: "t2" }));
    await aplicarEvento(b.admin, { type: "email.delivered", created_at: "t3", data: { email_id: "e1" } });
    expect(b.atualizacoes[0]).toEqual({ delivered_at: "t3" });
  });

  it("devolução definitiva e spam entram na lista de descadastro; devolução temporária não", async () => {
    const b = bancoDeTeste(linha());
    await aplicarEvento(b.admin, { type: "email.bounced", data: { email_id: "e1", bounce: { type: "Permanent" } } });
    expect(b.descadastros[0]).toMatchObject({ motivo: "devolucao", email_hash: hashDoEmail(ORG, "maria@gmail.com") });
    const b2 = bancoDeTeste(linha());
    await aplicarEvento(b2.admin, { type: "email.bounced", data: { email_id: "e1", bounce: { type: "Transient" } } });
    expect(b2.descadastros).toEqual([]);
    const b3 = bancoDeTeste(linha());
    await aplicarEvento(b3.admin, { type: "email.complained", data: { email_id: "e1" } });
    expect(b3.atualizacoes[0]).toMatchObject({ status: "opted_out" });
    expect(b3.descadastros[0]).toMatchObject({ motivo: "reclamacao" });
  });

  it("evento repetido e evento de e-mail que não é de campanha não mudam nada", async () => {
    const b = bancoDeTeste(linha({ status: "delivered", delivered_at: "t1" }));
    expect(await aplicarEvento(b.admin, { type: "email.delivered", data: { email_id: "e1" } })).toBe("ignorado");
    expect(b.atualizacoes).toEqual([]);
    const b2 = bancoDeTeste(null);
    expect(await aplicarEvento(b2.admin, { type: "email.delivered", data: { email_id: "e9" } })).toBe("sem_destinatario");
  });
});

describe("o lote do Resend", () => {
  beforeEach(() => {
    resendMock.batchSend.mockReset();
    resendMock.instalacao.RESEND_API_KEY = "re_teste";
  });
  const email = (to: string) => ({ from: "A <a@x.co>", to, subject: "s", html: "h", text: "t", headers: {}, tags: [] });

  it("recusado não ocupa posição: cada id volta para o e-mail certo", async () => {
    resendMock.batchSend.mockResolvedValue({
      data: { data: [{ id: "id-a" }, { id: "id-c" }], errors: [{ index: 1, message: "invalid to" }] },
      error: null,
    });
    const r = await enviarLote([email("a@x.co"), email("ruim"), email("c@x.co")], "chave-1");
    expect(r).toEqual({ ok: true, ids: ["id-a", null, "id-c"], erros: [{ indice: 1, mensagem: "invalid to" }] });
    expect(resendMock.batchSend.mock.calls[0]![1]).toEqual({ idempotencyKey: "chave-1", batchValidation: "permissive" });
  });

  it("limite de envio é espera, não pausa", async () => {
    resendMock.batchSend.mockResolvedValue({ data: null, error: { message: "Too many requests", name: "rate_limit_exceeded" } });
    expect(await enviarLote([email("a@x.co")], "k")).toEqual({ ok: false, mensagem: "Too many requests", limite: true });
  });

  it("⛔ sem a chave da plataforma não manda nada", async () => {
    resendMock.instalacao.RESEND_API_KEY = null;
    await expect(enviarLote([email("a@x.co")], "k")).rejects.toBeInstanceOf(ResendNaoConfigurado);
    expect(resendMock.batchSend).not.toHaveBeenCalled();
  });
});

describe("a campanha no validador", () => {
  const comum = { name: "Teste", base_legal: "consent" as const };
  const email = { dominio_id: ORG, remetente: "contato", assunto: "Oi", formato: "simples" as const };

  it("e-mail exige domínio e remetente; WhatsApp exige número", () => {
    expect(criarCampanhaSchema.safeParse({ ...comum, canal: "email", email }).success).toBe(true);
    expect(criarCampanhaSchema.safeParse({ ...comum, canal: "email" }).success).toBe(false);
    expect(criarCampanhaSchema.safeParse({ ...comum }).success).toBe(false);
    expect(criarCampanhaSchema.safeParse({ ...comum, channel_session_id: ORG }).success).toBe(true);
  });

  it("⛔ remetente com espaço ou acento é recusado", () => {
    expect(criarCampanhaSchema.safeParse({ ...comum, canal: "email", email: { ...email, remetente: "fale conosco" } }).success).toBe(false);
  });

  it("texto longo cabe no e-mail e não no WhatsApp", () => {
    const longo = "x".repeat(5000);
    expect(criarCampanhaSchema.safeParse({ ...comum, canal: "email", email, message_body: longo }).success).toBe(true);
    expect(criarCampanhaSchema.safeParse({ ...comum, channel_session_id: ORG, message_body: longo }).success).toBe(false);
  });
});

describe("domínio, rotas públicas e o banco", () => {
  it("o domínio digitado vira o nome puro", () => {
    expect(normalizarDominio(" https://www.SuaEmpresa.com.br/contato ")).toBe("suaempresa.com.br");
  });

  it("descadastro e webhook passam sem sessão; o resto do e-mail não", () => {
    expect(isPublicPath("/api/v1/email/descadastro")).toBe(true);
    expect(isPublicPath("/descadastro/abc.def")).toBe(true);
    expect(isPublicPath("/api/v1/webhooks/resend")).toBe(true);
    expect(isPublicPath("/api/v1/email/dominios")).toBe(false);
    expect(isPublicPath("/api/v1/email/webhook")).toBe(false);
  });

  it("o corpo da 9912 está no baseline, sem diferença", () => {
    const raiz = join(__dirname, "..", "..");
    const migration = readFileSync(
      join(raiz, "supabase/migrations/20261030210000_9912_campanha_de_email_pelo_resend.sql"),
      "utf8",
    );
    expect(readFileSync(join(raiz, "supabase/baseline.sql"), "utf8")).toContain(
      migration.split("\n").slice(2).join("\n"),
    );
  });
});
