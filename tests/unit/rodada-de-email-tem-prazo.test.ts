// @vitest-environment node
/**
 * A RODADA DO E-MAIL TEM PRAZO POR CAIXA E PRAZO TOTAL.
 *
 * As caixas de todas as empresas são lidas uma depois da outra. O cliente IMAP
 * só tem prazo de inatividade, que recomeça a cada byte, então uma caixa lenta
 * segurava a rodada e as caixas das outras empresas ficavam sem ser lidas.
 * Agora a caixa que estoura o prazo fica para a próxima rodada e as outras
 * seguem; e a rodada inteira para antes do minuto do agendador.
 *
 * Nenhum socket: o IMAP é um dublê que trava até ser fechado (ou para sempre).
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

const ORG_A = "fc000000-0000-4000-8000-00000000000a";
const ORG_B = "fc000000-0000-4000-8000-00000000000b";

const estado = vi.hoisted(() => ({
  comportamento: {} as Record<string, string>,
  lidas: [] as string[],
  fechadas: [] as string[],
}));

function imapDe(id: string) {
  let soltar: ((e: Error) => void) | null = null;
  return {
    mailbox: { uidNext: 5, uidValidity: "1" },
    connect: async () => {},
    getMailboxLock: () => {
      const c = estado.comportamento[id];
      if (c === "rapida") {
        estado.lidas.push(id);
        return Promise.resolve({ release: () => {} });
      }
      return new Promise((_ok, falha) => {
        if (c === "trava_ate_fechar") soltar = falha;
      });
    },
    fetch: async function* () {},
    logout: async () => {},
    close: () => {
      estado.fechadas.push(id);
      soltar?.(new Error("conexão fechada"));
    },
  };
}

vi.mock("@/lib/logger", () => ({ logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } }));
vi.mock("@/lib/organizacao/operante", () => ({ idsDeOrgsParadas: async () => [] }));
vi.mock("@/lib/channels/email/caixa", async (original) => ({
  ...(await original<Record<string, unknown>>()),
  montarCaixa: async (_admin: unknown, linha: { id: string; organization_id: string }) => ({
    id: linha.id,
    organizationId: linha.organization_id,
    endereco: `${linha.id}@empresa-ficticia.com`,
    senha: "x",
    metadata: {},
    config: {
      nome: "Empresa",
      usuario: "u",
      imapHost: "imap.provedor-ficticio.com",
      imapPort: 993,
      smtpHost: "smtp.provedor-ficticio.com",
      smtpPort: 465,
      ultimaUid: 4,
      uidValidity: "1",
      // O dublê do IMAP precisa saber de qual caixa é.
      __id: linha.id,
    },
  }),
  clienteImap: (c: { __id: string }) => imapDe(c.__id),
  motivoDaRecusaDosServidores: async () => null,
}));

import { rodarLeituraDeEmail } from "@/lib/channels/email/rodada";

function adminCom(linhas: Array<{ id: string; organization_id: string }>) {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const q: any = {
    select: () => q,
    eq: () => q,
    is: () => q,
    order: () => q,
    limit: async () => ({ data: linhas, error: null }),
    update: () => q,
    then: (ok: (v: unknown) => unknown) => Promise.resolve({ data: null, error: null }).then(ok),
  };
  // O ponteiro da leitura vai pela função `fn_email_gravar_leitura` (9973).
  return { from: () => q, rpc: async () => ({ data: true, error: null }) } as never;
}

beforeEach(() => {
  estado.comportamento = {};
  estado.lidas = [];
  estado.fechadas = [];
});

describe("prazo por caixa", () => {
  it("a caixa lenta da empresa A é fechada no prazo e a caixa da empresa B é lida", async () => {
    estado.comportamento = { a: "trava_ate_fechar", b: "rapida" };
    const r = await rodarLeituraDeEmail(
      adminCom([
        { id: "a", organization_id: ORG_A },
        { id: "b", organization_id: ORG_B },
      ]),
      { prazoPorCaixaMs: 100, prazoDaRodadaMs: 10_000 },
    );
    expect(estado.fechadas).toContain("a");
    expect(estado.lidas).toEqual(["b"]);
    expect(r).toMatchObject({ caixas: 2, falhas: 1, adiadas: 0 });
  });

  it("nem uma caixa que não solta ao ser fechada segura as outras", async () => {
    estado.comportamento = { a: "trava_para_sempre", b: "rapida" };
    const inicio = Date.now();
    const r = await rodarLeituraDeEmail(
      adminCom([
        { id: "a", organization_id: ORG_A },
        { id: "b", organization_id: ORG_B },
      ]),
      { prazoPorCaixaMs: 100, prazoDaRodadaMs: 10_000 },
    );
    expect(estado.lidas).toEqual(["b"]);
    expect(r.falhas).toBe(1);
    expect(Date.now() - inicio).toBeLessThan(5_000);
  });
});

describe("prazo da rodada", () => {
  it("o que não cabe fica para a próxima rodada, contado", async () => {
    estado.comportamento = { a: "rapida", b: "rapida", c: "rapida" };
    let relogio = 0;
    const r = await rodarLeituraDeEmail(
      adminCom([
        { id: "a", organization_id: ORG_A },
        { id: "b", organization_id: ORG_B },
        { id: "c", organization_id: ORG_B },
      ]),
      {
        prazoDaRodadaMs: 10_000,
        // Cada consulta ao relógio anda 4 s: depois da primeira caixa, a sobra
        // da rodada fica abaixo do mínimo.
        agora: () => (relogio += 4_000),
      },
    );
    expect(estado.lidas).toEqual(["a"]);
    expect(r).toMatchObject({ caixas: 1, adiadas: 2 });
  });
});
