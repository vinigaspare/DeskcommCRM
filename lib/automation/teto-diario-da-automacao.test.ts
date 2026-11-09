/**
 * O TETO DIÁRIO DA AUTOMAÇÃO conta no `pacing_ledger`.
 *
 * O teto lia uma tabela sem escritor, e a ação não gravava o que mandava: a
 * regra disparada por formulário público mandava sem teto, e o agente seguia
 * achando o número folgado. Aqui se mede o par:
 *
 * 1. `checkDailyLimit` adia quando o ledger do dia chegou ao teto (o do CRM ou
 *    o de aquecimento, no número com risco de banimento), e a volta é a
 *    abertura da janela depois da meia-noite local;
 * 2. `contarEnvioDaAutomacao` grava no ledger o que saiu, e nunca lança;
 * 3. a ação `send_whatsapp_message` chama a contagem depois do envio.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

import {
  argumentos,
  bancoFalso,
  operacao,
  type Cadeia,
  type Resposta,
} from "@/tests/helpers/banco-falso-da-cobranca";
import type { ActionCtx } from "@/lib/automation/types";

import { checkDailyLimit } from "./throttle";
import type * as ContarEnvio from "./contar-envio";

// O módulo é substituído no fim do arquivo para medir a AÇÃO; aqui vale o de verdade.
const { contarEnvioDaAutomacao } = await vi.importActual<typeof ContarEnvio>("./contar-envio");

const ORG = "11111111-1111-4111-8111-111111111111";
const CANAL = "22222222-2222-4222-8222-222222222222";

/** 13:00Z = 10:00 em São Paulo: dentro da janela padrão do número. */
const AGORA = new Date("2026-11-09T13:00:00Z");

function mundo(entrada: {
  limite: number | null;
  provider: string;
  enviadosHoje: number;
  /** Criação da sessão. Padrão: ontem (número novo). */
  criadaEm?: string;
  aquecimentoDesde?: string | null;
}) {
  return (c: Cadeia): Resposta => {
    if (c.tabela === "channel_sessions") {
      return {
        data: {
          daily_message_limit: entrada.limite,
          provider: entrada.provider,
          created_at: entrada.criadaEm ?? "2026-11-08T13:00:00Z",
          warmup_started_at: entrada.aquecimentoDesde ?? null,
        },
      };
    }
    if (c.tabela === "pacing_ledger") {
      // A contagem do dia é a leitura com `gte`; a outra é o último envio.
      if (c.passos.some((p) => p.metodo === "gte")) return { count: entrada.enviadosHoje };
      return { data: entrada.enviadosHoje > 0 ? { sent_at: "2026-11-09T12:00:00Z" } : null };
    }
    if (c.tabela === "organizations") return { data: { timezone: "America/Sao_Paulo" } };
    return { data: null };
  };
}

describe("checkDailyLimit conta o que o número já mandou hoje", () => {
  it("teto do CRM atingido no ledger: adia, e a volta é a abertura da janela do dia seguinte", async () => {
    const banco = bancoFalso(mundo({ limite: 2, provider: "waha", enviadosHoje: 2 }));
    const v = await checkDailyLimit(banco.cliente as never, ORG, CANAL, AGORA);
    expect(v.allowed).toBe(false);
    expect(v.reason).toBe("daily_limit");
    const volta = new Date(v.retry_at!).toLocaleString("pt-BR", {
      timeZone: "America/Sao_Paulo",
      day: "2-digit",
      hour: "2-digit",
    });
    expect(volta).toContain("10");
    expect(volta).toContain("07");
  });

  it("teto de aquecimento: número novo com risco de banimento para no degrau do dia", async () => {
    // Sem linha em channel_knobs, a idade sai da criação da sessão (ontem).
    const banco = bancoFalso(mundo({ limite: 300, provider: "waha", enviadosHoje: 20 }));
    expect((await checkDailyLimit(banco.cliente as never, ORG, CANAL, AGORA)).allowed).toBe(false);
  });

  it("sessão ANTIGA sem linha em channel_knobs não cai no degrau de número novo", async () => {
    // O agente e as campanhas tratam a falta da linha como idade 0. Para a
    // automação isso poria o número antigo de um cliente real em 20 por dia
    // depois da atualização: a idade cai na criação da sessão.
    const banco = bancoFalso(
      mundo({ limite: 300, provider: "waha", enviadosHoje: 20, criadaEm: "2025-01-10T12:00:00Z" }),
    );
    expect((await checkDailyLimit(banco.cliente as never, ORG, CANAL, AGORA)).allowed).toBe(true);
  });

  it("o início do aquecimento registrado na sessão vale antes da criação", async () => {
    const banco = bancoFalso(
      mundo({
        limite: 300,
        provider: "waha",
        enviadosHoje: 20,
        criadaEm: "2025-01-10T12:00:00Z",
        aquecimentoDesde: "2026-11-08T12:00:00Z",
      }),
    );
    expect((await checkDailyLimit(banco.cliente as never, ORG, CANAL, AGORA)).allowed).toBe(false);
  });

  it("canal oficial não tem aquecimento: só o teto do CRM vale", async () => {
    const banco = bancoFalso(mundo({ limite: 300, provider: "meta_cloud", enviadosHoje: 20 }));
    expect((await checkDailyLimit(banco.cliente as never, ORG, CANAL, AGORA)).allowed).toBe(true);
  });

  it("controle: abaixo dos tetos, libera", async () => {
    const banco = bancoFalso(mundo({ limite: 300, provider: "waha", enviadosHoje: 3 }));
    expect((await checkDailyLimit(banco.cliente as never, ORG, CANAL, AGORA)).allowed).toBe(true);
  });
});

describe("contarEnvioDaAutomacao", () => {
  const insercoes = (b: ReturnType<typeof bancoFalso>) =>
    b.cadeias.filter((c) => c.tabela === "pacing_ledger" && operacao(c) === "insert");

  it("grava uma linha por mensagem que saiu", async () => {
    const b = bancoFalso();
    await contarEnvioDaAutomacao(b.cliente as never, ORG, CANAL, { status: "sent" }, AGORA);
    const [linha] = insercoes(b);
    expect(argumentos(linha!, "insert")?.[0]).toEqual({
      organization_id: ORG,
      channel_session_id: CANAL,
      sent_at: AGORA.toISOString(),
    });
  });

  it("não conta o que não saiu", async () => {
    const b = bancoFalso();
    await contarEnvioDaAutomacao(b.cliente as never, ORG, CANAL, { status: "failed" });
    await contarEnvioDaAutomacao(b.cliente as never, ORG, CANAL, { status: "queued" });
    await contarEnvioDaAutomacao(b.cliente as never, ORG, CANAL, null);
    expect(insercoes(b)).toHaveLength(0);
  });

  it("nunca lança, nem com um cliente quebrado", async () => {
    const quebrado = {
      from: () => {
        throw new Error("sem banco");
      },
    };
    await expect(
      contarEnvioDaAutomacao(quebrado as never, ORG, CANAL, { status: "sent" }),
    ).resolves.toBeUndefined();
  });
});

const acao = vi.hoisted(() => ({
  contar: vi.fn(async (..._args: unknown[]) => undefined),
  enviar: vi.fn(async (..._args: unknown[]) => ({ id: "msg-1", status: "sent" })),
}));

vi.mock("@/lib/automation/contar-envio", async (original) => ({
  ...(await original<Record<string, unknown>>()),
  contarEnvioDaAutomacao: acao.contar,
}));
vi.mock("@/app/api/v1/messages/_handler", () => ({ sendMessageHandler: acao.enviar }));
vi.mock("@/lib/atendimento/origem-automacao", () => ({
  serviceForAutomation: async () => ({ conversation_id: "conversa-1", organization_id: ORG }),
}));
vi.mock("@/lib/agenda/efeito", () => ({ assertAgendaEffectSupabase: async () => undefined }));
vi.mock("@/lib/automation/desfecho-do-envio", () => ({
  reportarEnvio: async () => ({ type: "send_whatsapp_message", status: "success" }),
}));

describe("a ação de WhatsApp conta o que mandou", () => {
  beforeEach(() => {
    acao.contar.mockClear();
    acao.enviar.mockClear();
  });

  it("depois do envio, a mensagem entra no ritmo do número", async () => {
    const { getAction } = await import("@/lib/automation/actions");
    await import("@/lib/automation/actions/send-whatsapp");
    const executor = getAction("send_whatsapp_message")!;
    const admin = bancoFalso().cliente as unknown as ActionCtx["admin"];
    await executor.execute(
      {
        admin,
        organizationId: ORG,
        ruleId: "regra-1",
        ruleName: "Boas-vindas",
        event: { id: "evento-1" } as ActionCtx["event"],
        requestId: "req-1",
        context: { contact: { id: "contato-1", phone_number: "+5511999990001", name: "Ana" } },
      },
      { channel_session_id: CANAL, template: "Oi {{nome}}" },
    );
    expect(acao.enviar).toHaveBeenCalledTimes(1);
    expect(acao.contar).toHaveBeenCalledWith(admin, ORG, CANAL, { id: "msg-1", status: "sent" });
  });
});
