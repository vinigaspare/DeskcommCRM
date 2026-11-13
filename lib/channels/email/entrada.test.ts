// @vitest-environment node
import { simpleParser } from "mailparser";
import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * A ENTRADA DO E-MAIL e o que o cabeçalho escrito por quem manda pode decidir.
 *
 * - O From só fala pela ficha quando o servidor que recebeu aprovou o domínio
 *   (`Authentication-Results` do topo, alinhado ao From). Sem prova, o pedido de
 *   parar para só o e-mail da conversa: nada de bloqueio da ficha, negócio
 *   perdido ou demanda encerrada (isso tudo mora em `aplicarEfeitosPosEntrada`).
 * - O Date do cabeçalho não ordena a conversa: `sent_at` é a hora de chegada.
 * - Um e-mail que não consegue entrar não trava a caixa: depois de
 *   `TENTATIVAS_POR_EMAIL` rodadas a leitura passa dele e avisa a Central.
 */

const deps = vi.hoisted(() => ({
  efeitos: vi.fn(async () => {}),
  marcar: vi.fn(async () => {}),
  audit: vi.fn(async () => {}),
  imap: null as unknown,
}));

vi.mock("@/lib/channels/pos-entrada", () => ({ aplicarEfeitosPosEntrada: deps.efeitos }));
vi.mock("@/lib/channels/marcar-conversa", () => ({ marcarConversaComMensagem: deps.marcar }));
vi.mock("@/lib/contacts/conflito-unico", () => ({ encontrarContatoPorEmail: vi.fn(async () => ({ id: CONTATO })) }));
vi.mock("@/lib/audit", () => ({ audit: deps.audit }));
vi.mock("@/lib/logger", () => ({ logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } }));
vi.mock("./caixa", async (original) => ({
  ...(await original<typeof CaixaModulo>()),
  clienteImap: () => deps.imap,
  // A régua de destino dos servidores tem casos próprios em
  // `tests/unit/email-servidor-passa-pela-regua.test.ts`; aqui o servidor é aceito.
  motivoDaRecusaDosServidores: async () => null,
}));

import { lerCaixa, provaDoRemetente, receberEmail, TENTATIVAS_POR_EMAIL } from "./entrada";
import type * as CaixaModulo from "./caixa";
import type { CaixaConectada } from "./caixa";

const ORG = "f9000000-0000-4000-8000-000000000001";
const SESSAO = "f9000000-0000-4000-8000-000000000002";
const CONTATO = "f9000000-0000-4000-8000-000000000003";
const CONVERSA = "f9000000-0000-4000-8000-000000000004";

const AR_APROVADO =
  "Authentication-Results: mx.provedor.com;\r\n" +
  "       dkim=pass header.i=@cliente.com.br header.s=s1 header.b=abc;\r\n" +
  "       spf=pass (provedor.com: domain of ana@cliente.com.br designates 1.2.3.4) smtp.mailfrom=ana@cliente.com.br;\r\n" +
  "       dmarc=pass (p=NONE) header.from=cliente.com.br\r\n";
const AR_REPROVADO = "Authentication-Results: mx.provedor.com; spf=softfail smtp.mailfrom=cliente.com.br; dkim=none; dmarc=fail header.from=cliente.com.br\r\n";

function bruto(opcoes: { ar?: string; corpo?: string; data?: string; id?: string; assunto?: string } = {}): Buffer {
  return Buffer.from(
    (opcoes.ar ?? "") +
      "From: Ana <ana@cliente.com.br>\r\n" +
      "To: contato@empresa.com\r\n" +
      `Date: ${opcoes.data ?? "Mon, 09 Nov 2026 12:00:00 +0000"}\r\n` +
      `Subject: ${opcoes.assunto ?? "Orçamento"}\r\n` +
      `Message-ID: <${opcoes.id ?? "m1"}@cliente.com.br>\r\n` +
      "\r\n" +
      `${opcoes.corpo ?? "Quero um orçamento"}\r\n`,
  );
}

const parse = (o: Parameters<typeof bruto>[0] = {}) => simpleParser(bruto(o));

interface Registro {
  mensagens: Array<Record<string, unknown>>;
  conversas: Array<Record<string, unknown>>;
  contatos: Array<Record<string, unknown>>;
  sessoes: Array<Record<string, unknown>>;
  avisos: Array<Record<string, unknown>>;
}

function criarAdmin(estado: { paradoEm?: string | null; quebraSe?: (corpo: string) => boolean } = {}) {
  const r: Registro = { mensagens: [], conversas: [], contatos: [], sessoes: [], avisos: [] };
  let n = 0;
  const from = (tabela: string) => {
    let op: "select" | "insert" | "update" = "select";
    let valor: Record<string, unknown> | null = null;
    const resultado = () => {
      if (tabela === "messages" && op === "insert") {
        if (estado.quebraSe?.(String(valor!.body))) return { data: null, error: { code: "22P05", message: "texto inválido" } };
        r.mensagens.push(valor!);
        return { data: { id: `msg-${++n}` }, error: null };
      }
      if (tabela === "conversations" && op === "update") r.conversas.push(valor!);
      if (tabela === "conversations" && op === "select") return { data: { email_parado_em: estado.paradoEm ?? null }, error: null };
      if (tabela === "contacts" && op !== "select") r.contatos.push(valor!);
      if (tabela === "channel_sessions" && op === "update") r.sessoes.push(valor!);
      if (tabela === "agent_inbox_items" && op === "insert") r.avisos.push(valor!);
      return { data: null, error: null };
    };
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const q: any = {
      select: () => q,
      insert: (v: Record<string, unknown>) => ((op = "insert"), (valor = v), q),
      update: (v: Record<string, unknown>) => ((op = "update"), (valor = v), q),
      eq: () => q,
      is: () => q,
      not: () => q,
      maybeSingle: async () => resultado(),
      single: async () => resultado(),
      then: (ok: (v: unknown) => unknown) => Promise.resolve(resultado()).then(ok),
    };
    return q;
  };
  // O ponteiro da leitura vai pela função `fn_email_gravar_leitura` (9973): o
  // registro guarda o que ela recebeu no formato da linha do canal, que é o que
  // os casos leem (`metadata.email` e `status`).
  const admin = {
    from,
    rpc: async (fn: string, args: Record<string, unknown>) => {
      if (fn === "fn_email_gravar_leitura") {
        const ponteiro = args.p_ponteiro as Record<string, unknown>;
        r.sessoes.push({ metadata: { email: ponteiro }, status: ponteiro.erro ? "FAILED" : "WORKING", args });
        return { data: true, error: null };
      }
      return { data: CONVERSA, error: null };
    },
  };
  return { admin: admin as never, r };
}

const CAIXA: CaixaConectada = {
  id: SESSAO,
  organizationId: ORG,
  endereco: "contato@empresa.com",
  senha: "x",
  senhaCifrada: "\\x00",
  metadata: {},
  config: {
    nome: "Empresa",
    usuario: "contato@empresa.com",
    imapHost: "imap.empresa.com",
    imapPort: 993,
    smtpHost: "smtp.empresa.com",
    smtpPort: 465,
    ultimaUid: 10,
    uidValidity: "1",
  },
};

beforeEach(() => {
  vi.clearAllMocks();
});

describe("provaDoRemetente: o que o servidor que recebeu diz do domínio", () => {
  it("DMARC, DKIM ou SPF aprovados e alinhados ao From provam", async () => {
    expect(provaDoRemetente(await parse({ ar: AR_APROVADO }), "ana@cliente.com.br")).toMatchObject({
      prova: true,
      spf: "pass",
      dkim: "pass",
      dmarc: "pass",
    });
    const soDkim = "Authentication-Results: mx.provedor.com; dkim=pass header.d=cliente.com.br; spf=none; dmarc=none\r\n";
    expect(provaDoRemetente(await parse({ ar: soDkim }), "ana@cliente.com.br").prova).toBe(true);
    const soSpf = "Authentication-Results: mx.provedor.com; spf=pass smtp.mailfrom=envio.cliente.com.br\r\n";
    expect(provaDoRemetente(await parse({ ar: soSpf }), "ana@cliente.com.br").prova).toBe(true);
  });

  it("o servidor que começa direto no resultado, sem nome, também conta", async () => {
    const semNome = "Authentication-Results: spf=pass (sender IP is 1.2.3.4) smtp.mailfrom=cliente.com.br; dkim=none (message not signed) header.d=none;dmarc=none action=none header.from=cliente.com.br;\r\n";
    expect(provaDoRemetente(await parse({ ar: semNome }), "ana@cliente.com.br").prova).toBe(true);
  });

  it("sem o cabeçalho, ou com tudo reprovado, não há prova", async () => {
    expect(provaDoRemetente(await parse(), "ana@cliente.com.br").prova).toBe(false);
    expect(provaDoRemetente(await parse({ ar: AR_REPROVADO }), "ana@cliente.com.br")).toMatchObject({
      prova: false,
      dmarc: "fail",
    });
  });

  it("um pass de OUTRO domínio não prova o From", async () => {
    const outro = "Authentication-Results: mx.provedor.com; dkim=pass header.d=outro.com; spf=pass smtp.mailfrom=x@outro.com; dmarc=fail header.from=cliente.com.br\r\n";
    expect(provaDoRemetente(await parse({ ar: outro }), "ana@cliente.com.br").prova).toBe(false);
  });

  it("vale o cabeçalho do topo: um aprovado escrito mais abaixo não conta", async () => {
    const m = await parse({ ar: AR_REPROVADO + AR_APROVADO });
    expect(provaDoRemetente(m, "ana@cliente.com.br").prova).toBe(false);
  });

  it("pass dentro de comentário não é resultado", async () => {
    const comentario = "Authentication-Results: mx.provedor.com; spf=fail (dmarc=pass header.from=cliente.com.br) smtp.mailfrom=cliente.com.br\r\n";
    expect(provaDoRemetente(await parse({ ar: comentario }), "ana@cliente.com.br").prova).toBe(false);
  });
});

describe("e-mail sem prova de domínio: o pedido de parar não fala pela ficha", () => {
  it("para só o e-mail da conversa, audita, e não roda os efeitos (bloqueio, negócio, demanda, IA)", async () => {
    const { admin, r } = criarAdmin();
    const entrou = await receberEmail(admin, CAIXA, await parse({ corpo: "parar" }));
    expect(entrou).toBe(true);
    expect(r.mensagens).toHaveLength(1);
    expect(deps.efeitos).not.toHaveBeenCalled();
    expect(r.conversas.some((c) => typeof c.email_parado_em === "string")).toBe(true);
    expect(r.contatos).toEqual([]);
    expect(deps.audit).toHaveBeenCalledWith(
      expect.objectContaining({ action: "email_channel.sender_stopped", organizationId: ORG, resourceId: CONVERSA }),
    );
  });

  it("a mensagem leva a marca que o turno da IA lê", async () => {
    const { admin, r } = criarAdmin();
    await receberEmail(admin, CAIXA, await parse({ corpo: "Quero um orçamento" }));
    const email = (r.mensagens[0]!.metadata as { email: Record<string, unknown> }).email;
    expect(email.sem_prova).toBe(true);
    expect(deps.efeitos).toHaveBeenCalledTimes(1);
  });

  it("com o e-mail da conversa parado, a mensagem entra e nada nasce dela", async () => {
    const { admin, r } = criarAdmin({ paradoEm: "2026-11-09T12:00:00Z" });
    expect(await receberEmail(admin, CAIXA, await parse({ ar: AR_APROVADO, corpo: "Oi de novo" }))).toBe(true);
    expect(r.mensagens).toHaveLength(1);
    expect(deps.efeitos).not.toHaveBeenCalled();
  });

  it("CONTROLE: com prova de domínio, o pedido de parar segue para o opt-out da ficha", async () => {
    const { admin, r } = criarAdmin();
    await receberEmail(admin, CAIXA, await parse({ ar: AR_APROVADO, corpo: "parar" }));
    expect(deps.efeitos).toHaveBeenCalledTimes(1);
    expect(r.conversas.some((c) => "email_parado_em" in c)).toBe(false);
    const email = (r.mensagens[0]!.metadata as { email: Record<string, unknown> }).email;
    expect(email.sem_prova).toBeUndefined();
    expect(deps.audit).not.toHaveBeenCalled();
  });
});

describe("o Date do cabeçalho não ordena a conversa", () => {
  it("uma data no futuro fica guardada, mas sent_at e a conversa usam a hora de chegada", async () => {
    const { admin, r } = criarAdmin();
    const antes = Date.now();
    await receberEmail(admin, CAIXA, await parse({ ar: AR_APROVADO, data: "Fri, 01 Jan 2099 00:00:00 +0000" }));
    const sentAt = Date.parse(String(r.mensagens[0]!.sent_at));
    expect(sentAt).toBeGreaterThanOrEqual(antes - 1000);
    expect(sentAt).toBeLessThan(Date.now() + 1000);
    expect((r.mensagens[0]!.metadata as { email: Record<string, unknown> }).email.data_do_cabecalho).toBe(
      "2099-01-01T00:00:00.000Z",
    );
    const marcada = (deps.marcar.mock.calls[0] as unknown as [unknown, { at: string }])[1];
    expect(Date.parse(marcada.at)).toBeLessThan(Date.now() + 1000);
  });

  it("o caractere nulo sai do corpo antes de gravar", async () => {
    const { admin, r } = criarAdmin();
    await receberEmail(admin, CAIXA, await parse({ ar: AR_APROVADO, corpo: "ola\u0000mundo" }));
    expect(String(r.mensagens[0]!.body)).toBe("olamundo");
  });
});

describe("um e-mail que falha ao entrar não trava a caixa", () => {
  function imapCom(mensagens: Array<{ uid: number; source: Buffer }>) {
    return {
      connect: vi.fn(async () => {}),
      getMailboxLock: vi.fn(async () => ({ release: () => {} })),
      mailbox: { uidNext: 13, uidValidity: "1" },
      fetch: async function* () {
        for (const m of mensagens) yield m;
      },
      logout: vi.fn(async () => {}),
      close: vi.fn(),
    };
  }
  const caixaApos = (r: Registro) =>
    ((r.sessoes.at(-1)!.metadata as { email: Record<string, unknown> }).email) as {
      ultimaUid: number;
      falhaPendente: { uid: number; tentativas: number } | null;
      ultimaPulada: { uid: number } | null;
    };

  it(`depois de ${TENTATIVAS_POR_EMAIL} rodadas o ponteiro passa dele, os seguintes entram e a Central é avisada`, async () => {
    const mensagens = [
      { uid: 11, source: bruto({ ar: AR_APROVADO, corpo: "QUEBRA", id: "q" }) },
      { uid: 12, source: bruto({ ar: AR_APROVADO, corpo: "Bom dia", id: "b" }) },
    ];
    let caixa = CAIXA;
    let ultimo: Registro | null = null;
    for (let rodada = 1; rodada <= TENTATIVAS_POR_EMAIL; rodada++) {
      deps.imap = imapCom(mensagens.filter((m) => m.uid > (caixa.config.ultimaUid ?? 0)));
      const { admin, r } = criarAdmin({ quebraSe: (c) => c.includes("QUEBRA") });
      const res = await lerCaixa(admin, caixa);
      expect(res.erro).toBeNull();
      // A falha de um e-mail não derruba a caixa: o envio segue funcionando.
      expect(r.sessoes.at(-1)!.status).toBe("WORKING");
      const depois = caixaApos(r);
      if (rodada < TENTATIVAS_POR_EMAIL) {
        expect(depois.ultimaUid).toBe(10);
        expect(depois.falhaPendente).toMatchObject({ uid: 11, tentativas: rodada });
        expect(r.mensagens).toHaveLength(0);
        expect(r.avisos).toHaveLength(0);
      }
      caixa = { ...caixa, config: { ...caixa.config, ...(depois as object) } };
      ultimo = r;
    }
    const depois = caixaApos(ultimo!);
    expect(depois.ultimaUid).toBe(12);
    expect(depois.falhaPendente).toBeNull();
    expect(depois.ultimaPulada).toMatchObject({ uid: 11 });
    expect(ultimo!.mensagens.map((m) => m.body)).toEqual(["Bom dia"]);
    expect(ultimo!.avisos).toHaveLength(1);
    expect(ultimo!.avisos[0]).toMatchObject({ organization_id: ORG, kind: "event_dead" });
  });

  it("CONTROLE: sem falha, a rodada lê tudo e não deixa pendência", async () => {
    deps.imap = imapCom([
      { uid: 11, source: bruto({ ar: AR_APROVADO, id: "a" }) },
      { uid: 12, source: bruto({ ar: AR_APROVADO, id: "b" }) },
    ]);
    const { admin, r } = criarAdmin();
    const res = await lerCaixa(admin, CAIXA);
    expect(res).toMatchObject({ lidos: 2, erro: null });
    expect(caixaApos(r)).toMatchObject({ ultimaUid: 12, falhaPendente: null });
  });

  it("⭐ a rodada grava só o ponteiro, pela função, e diz qual caixa leu", async () => {
    deps.imap = imapCom([{ uid: 11, source: bruto({ ar: AR_APROVADO, id: "a" }) }]);
    const { admin, r } = criarAdmin();
    await lerCaixa(admin, { ...CAIXA, metadata: { ai_gate: "fechado", disabled: true } });
    // Nada de `update` do canal com o metadata inteiro.
    expect(r.sessoes).toHaveLength(1);
    const args = r.sessoes[0]!.args as Record<string, unknown>;
    expect(args).toMatchObject({
      p_org: ORG,
      p_canal: SESSAO,
      p_senha_lida: CAIXA.senhaCifrada,
      p_imap_host: CAIXA.config.imapHost,
      p_usuario: CAIXA.config.usuario,
    });
    expect(Object.keys(args.p_ponteiro as object).sort()).toEqual(
      ["erro", "falhaPendente", "uidValidity", "ultimaLeitura", "ultimaPulada", "ultimaUid"].sort(),
    );
  });
});
