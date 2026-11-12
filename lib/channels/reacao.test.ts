import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/logger", () => ({
  logger: { warn: () => {}, error: () => {}, info: () => {}, debug: () => {} },
}));

import { emojiDaReacao, escaparLike, gravarReacaoDeMensagem } from "./reacao";

/**
 * O alvo da reação fica no número que a recebeu, e o sufixo vale literalmente.
 *
 * O dublê aplica o LIKE do Postgres de verdade (`%`, `_` e o escape `\`), porque
 * é a semântica do curinga que está em jogo: um dublê que só fizesse `endsWith`
 * passaria com o curinga vivo.
 */
type Linha = {
  id: string;
  organization_id: string;
  channel_session_id: string;
  conversation_id: string;
  contact_id: string;
  external_id: string | null;
  type?: string;
  [k: string]: unknown;
};

function likeParaRegex(padrao: string): RegExp {
  let re = "";
  for (let i = 0; i < padrao.length; i++) {
    const c = padrao[i]!;
    if (c === "\\" && i + 1 < padrao.length) {
      re += padrao[++i]!.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    } else if (c === "%") re += "[\\s\\S]*";
    else if (c === "_") re += "[\\s\\S]";
    else re += c.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  }
  return new RegExp(`^${re}$`);
}

function banco(linhas: Linha[]) {
  const inseridas: Record<string, unknown>[] = [];
  const consulta = () => {
    const filtros: Array<(l: Linha) => boolean> = [];
    const q = {
      select: () => q,
      eq(coluna: string, valor: unknown) {
        filtros.push((l) => l[coluna] === valor);
        return q;
      },
      in(coluna: string, valores: unknown[]) {
        filtros.push((l) => valores.includes(l[coluna]));
        return q;
      },
      like(coluna: string, padrao: string) {
        const re = likeParaRegex(padrao);
        filtros.push((l) => typeof l[coluna] === "string" && re.test(l[coluna] as string));
        return q;
      },
      limit: () => q,
      async maybeSingle() {
        return { data: linhas.find((l) => filtros.every((f) => f(l))) ?? null, error: null };
      },
    };
    return q;
  };
  const admin = {
    from: () => ({
      select: () => consulta(),
      insert: (linha: Record<string, unknown>) => ({
        select: () => ({
          async maybeSingle() {
            inseridas.push(linha);
            return { data: { id: `nova-${inseridas.length}` }, error: null };
          },
        }),
      }),
    }),
  };
  return { admin: admin as never, inseridas };
}

const ORG = "org-1";
const SESSAO = "sessao-1";
const CAUDA = "3EB0B1A2C3D4E5F60718293A";

const daOutraConversa: Linha = {
  id: "msg-de-outro-contato",
  organization_id: ORG,
  channel_session_id: SESSAO,
  conversation_id: "conversa-de-outro",
  contact_id: "outro-contato",
  external_id: "false_5511999990000@c.us_AAAABBBBCCCCDDDDEEEE",
};

const args = (extra: Partial<Parameters<typeof gravarReacaoDeMensagem>[1]> = {}) => ({
  organizationId: ORG,
  channelSessionId: SESSAO,
  externalId: "reacao-1",
  alvoExternalId: "x",
  candidatosDoAlvo: ["nao-existe"],
  sufixoDoAlvo: `_${CAUDA}`,
  emoji: "👍",
  author: "595981000111@c.us",
  direction: "inbound" as const,
  sentAt: "2026-11-12T10:00:00.000Z",
  sentVia: "external_device",
  canal: "waha",
  ...extra,
});

describe("o alvo da reação", () => {
  it("o curinga no sufixo vale como texto: não acha a mensagem de outra conversa", async () => {
    const { admin, inseridas } = banco([daOutraConversa]);
    const desfecho = await gravarReacaoDeMensagem(admin, args({ sufixoDoAlvo: "_%" }));
    expect(desfecho).toEqual({ status: "sem_alvo" });
    expect(inseridas).toHaveLength(0);
  });

  it("mensagem de outro número da mesma empresa não é alvo, nem pela forma exata nem pelo sufixo", async () => {
    const deOutroNumero: Linha = {
      id: "msg-outro-numero",
      organization_id: ORG,
      channel_session_id: "sessao-2",
      conversation_id: "conversa-2",
      contact_id: "contato-2",
      external_id: CAUDA,
    };
    const { admin, inseridas } = banco([deOutroNumero]);
    expect(await gravarReacaoDeMensagem(admin, args({ candidatosDoAlvo: [CAUDA] }))).toEqual({ status: "sem_alvo" });
    expect(await gravarReacaoDeMensagem(admin, args())).toEqual({ status: "sem_alvo" });
    expect(inseridas).toHaveLength(0);
  });

  it("controle: a mensagem do mesmo número é achada pelo sufixo e a reação herda a conversa dela", async () => {
    const alvo: Linha = {
      id: "msg-alvo",
      organization_id: ORG,
      channel_session_id: SESSAO,
      conversation_id: "conversa-1",
      contact_id: "contato-1",
      external_id: `false_595981000111@c.us_${CAUDA}`,
    };
    const { admin, inseridas } = banco([daOutraConversa, alvo]);
    const desfecho = await gravarReacaoDeMensagem(admin, args());
    expect(desfecho).toMatchObject({ status: "gravada", conversationId: "conversa-1" });
    expect(inseridas[0]).toMatchObject({ reply_to_message_id: "msg-alvo", contact_id: "contato-1" });
  });

  it("o emoji gravado tem no máximo 16 pontos de código", async () => {
    const alvo: Linha = { ...daOutraConversa, id: "msg-alvo", external_id: CAUDA };
    const { admin, inseridas } = banco([alvo]);
    await gravarReacaoDeMensagem(admin, args({ candidatosDoAlvo: [CAUDA], emoji: "a".repeat(500) }));
    const gravado = (inseridas[0]!.metadata as { reaction: { emoji: string } }).reaction.emoji;
    expect(Array.from(gravado)).toHaveLength(16);
  });
});

describe("as peças", () => {
  it("escaparLike escapa barra, porcento e sublinhado", () => {
    expect(escaparLike("_a%b\\c")).toBe("\\_a\\%b\\\\c");
  });

  it("emojiDaReacao preserva o emoji composto e trata vazio como remoção", () => {
    const familia = "👨🏻‍👩🏻‍👧🏻‍👦🏻";
    expect(emojiDaReacao(familia)).toBe(familia);
    expect(emojiDaReacao("  ")).toBeNull();
    expect(emojiDaReacao(null)).toBeNull();
  });
});
