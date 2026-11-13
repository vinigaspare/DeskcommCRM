// @vitest-environment node
/**
 * O SERVIDOR DA CAIXA DE E-MAIL PASSA PELA RÉGUA DE DESTINO.
 *
 * A empresa escolhe o host do IMAP e do SMTP, e quem abre a conexão é o
 * servidor. Os dois hosts passam pela régua de destino de organização (pelo IP
 * resolvido) ao salvar e antes de toda conexão, e as portas ficam nas usuais.
 *
 * Nenhum caso abre socket: o DNS é dublado, o `ImapFlow` e o `nodemailer` são
 * dublês que contam conexão. O que se mede é que, recusado o destino, a conexão
 * NÃO é aberta.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

const dns = vi.hoisted(() => ({
  mapa: { redis: "172.18.0.3", "virou-interno.exemplo": "10.0.0.7" } as Record<string, string>,
}));
vi.mock("node:dns/promises", () => {
  const lookup = vi.fn(async (nome: string) => [{ address: dns.mapa[nome] ?? "93.184.216.34", family: 4 }]);
  return { lookup, default: { lookup } };
});

const rede = vi.hoisted(() => ({ imapConectou: 0, smtpVerificou: 0, smtpEnviou: 0, caixa: null as unknown }));

vi.mock("imapflow", () => ({
  ImapFlow: class {
    mailbox = { uidNext: 5, uidValidity: "1" };
    async connect() {
      rede.imapConectou++;
    }
    async mailboxOpen() {
      return { uidNext: 5, uidValidity: "1" };
    }
    async getMailboxLock() {
      return { release: () => {} };
    }
    async logout() {}
    close() {}
  },
}));
vi.mock("nodemailer", () => ({
  default: {
    createTransport: () => ({
      verify: async () => {
        rede.smtpVerificou++;
      },
      sendMail: async () => {
        rede.smtpEnviou++;
        return { messageId: "<m@exemplo>" };
      },
    }),
  },
}));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => ({}) }));
vi.mock("@/lib/logger", () => ({ logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } }));
vi.mock("@/lib/channels/email/caixa", async (original) => ({
  ...(await original<Record<string, unknown>>()),
  caixaPeloEndereco: async () => rede.caixa,
}));

import { conexaoSchema, testarCaixa, type CaixaConectada } from "@/lib/channels/email/caixa";
import { emailAdapter } from "@/lib/channels/email/adapter";
import { lerCaixa } from "@/lib/channels/email/entrada";

const ORG = "fc000000-0000-4000-8000-000000000001";
const SESSAO = "fc000000-0000-4000-8000-000000000002";

const DADOS = {
  endereco: "contato@empresa-ficticia.com",
  nome: "Empresa",
  senha: "senha-ficticia",
  imapHost: "imap.provedor-ficticio.com",
  imapPort: 993,
  smtpHost: "smtp.provedor-ficticio.com",
  smtpPort: 465,
};

function caixaCom(servidores: Partial<typeof DADOS>): CaixaConectada {
  const d = { ...DADOS, ...servidores };
  return {
    id: SESSAO,
    organizationId: ORG,
    endereco: d.endereco,
    senha: d.senha,
    senhaCifrada: "\\x00",
    metadata: {},
    config: {
      nome: d.nome,
      usuario: d.endereco,
      imapHost: d.imapHost,
      imapPort: d.imapPort,
      smtpHost: d.smtpHost,
      smtpPort: d.smtpPort,
      ultimaUid: 4,
      uidValidity: "1",
    },
  };
}

function adminQueGuarda() {
  const sessoes: Array<Record<string, unknown>> = [];
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const q: any = {
    update: (v: Record<string, unknown>) => (sessoes.push(v), q),
    eq: () => q,
    then: (ok: (v: unknown) => unknown) => Promise.resolve({ data: null, error: null }).then(ok),
  };
  // O ponteiro da leitura vai pela função `fn_email_gravar_leitura` (9973): o
  // registro guarda o estado que ela grava.
  const rpc = async (fn: string, args: { p_ponteiro: { erro?: string | null } }) => {
    if (fn === "fn_email_gravar_leitura") sessoes.push({ status: args.p_ponteiro.erro ? "FAILED" : "WORKING", args });
    return { data: true, error: null };
  };
  return { admin: { from: () => q, rpc } as never, sessoes };
}

const INTERNOS = [
  ["loopback", "127.0.0.1"],
  ["metadado de nuvem", "169.254.169.254"],
  ["serviço do compose", "redis"],
  ["nome que resolve para a rede privada", "virou-interno.exemplo"],
] as const;

beforeEach(() => {
  rede.imapConectou = 0;
  rede.smtpVerificou = 0;
  rede.smtpEnviou = 0;
  rede.caixa = null;
});

describe("as portas ficam nas usuais", () => {
  it.each([993, 143])("IMAP aceita %i", (porta) => {
    expect(conexaoSchema.safeParse({ ...DADOS, imapPort: porta }).success).toBe(true);
  });
  it.each([465, 587, 25, 2525])("SMTP aceita %i", (porta) => {
    expect(conexaoSchema.safeParse({ ...DADOS, smtpPort: porta }).success).toBe(true);
  });
  it.each([6379, 5432, 22, 80, 3000])("recusa %i nos dois", (porta) => {
    expect(conexaoSchema.safeParse({ ...DADOS, imapPort: porta }).success).toBe(false);
    expect(conexaoSchema.safeParse({ ...DADOS, smtpPort: porta }).success).toBe(false);
  });
});

describe("ao salvar: o teste da caixa não conecta em destino interno", () => {
  it.each(INTERNOS)("IMAP em %s", async (_rotulo, host) => {
    const r = await testarCaixa({ ...DADOS, imapHost: host });
    expect(r).toMatchObject({ ok: false, etapa: "servidor" });
    expect(rede.imapConectou).toBe(0);
    expect(rede.smtpVerificou).toBe(0);
  });

  it.each(INTERNOS)("SMTP em %s, com um IMAP público", async (_rotulo, host) => {
    const r = await testarCaixa({ ...DADOS, smtpHost: host });
    expect(r).toMatchObject({ ok: false, etapa: "servidor" });
    expect(rede.imapConectou).toBe(0);
    expect(rede.smtpVerificou).toBe(0);
  });

  it("servidor público conecta (guarda de vacuidade)", async () => {
    const r = await testarCaixa(DADOS);
    expect(r.ok).toBe(true);
    expect(rede.imapConectou).toBe(1);
    expect(rede.smtpVerificou).toBe(1);
  });
});

describe("ao conectar: configuração gravada que aponta para dentro", () => {
  it.each(INTERNOS)("a leitura não conecta no IMAP em %s, e a caixa mostra o motivo", async (_rotulo, host) => {
    const { admin, sessoes } = adminQueGuarda();
    const r = await lerCaixa(admin, caixaCom({ imapHost: host }));
    expect(rede.imapConectou).toBe(0);
    expect(r.erro).toMatch(/rede interna|não foi encontrado/);
    expect(sessoes.at(-1)).toMatchObject({ status: "FAILED" });
  });

  it("porta fora das usuais gravada direto no banco também não conecta", async () => {
    const { admin } = adminQueGuarda();
    const r = await lerCaixa(admin, caixaCom({ imapPort: 6379 }));
    expect(rede.imapConectou).toBe(0);
    expect(r.erro).toMatch(/porta do IMAP/);
  });

  it.each(INTERNOS)("o envio não abre o SMTP em %s", async (_rotulo, host) => {
    rede.caixa = caixaCom({ smtpHost: host });
    await expect(
      emailAdapter.send({
        organizationId: ORG,
        sessionRef: DADOS.endereco,
        to: "cliente@exemplo.com",
        providerConversationId: "cliente@exemplo.com",
        kind: "text",
        body: "oi",
      } as never),
    ).rejects.toThrow(/email_servidor_recusado/);
    expect(rede.smtpEnviou).toBe(0);
  });
});
