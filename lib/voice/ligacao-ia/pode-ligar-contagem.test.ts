/**
 * O limite diário da ligação da IA conta o dia da DISCAGEM, não o do pedido.
 *
 * Banco falso em memória que avalia de verdade os filtros que a contagem usa
 * (eq, neq, gte, in); o `.or()` do motivo de término fica de fora porque todas
 * as linhas daqui terminaram bem ou ainda não terminaram.
 */
import { describe, expect, it, vi } from "vitest";

vi.hoisted(() => {
  process.env.AI_CRED_AES_KEY ??= "iBc1Z2gYaAH4rEHs1dHQ2dvNQ6t4OfrdE1/Y6OSvtZY=";
});

import { carregarContextoParaLigar, decidirSePodeLigar } from "./pode-ligar";

type Linha = Record<string, unknown>;

function bancoFalso(tabelas: Record<string, Linha[]>) {
  const from = (nome: string) => {
    const linhas = tabelas[nome] ?? [];
    const filtros: Array<(l: Linha) => boolean> = [];
    let contar = false;
    const alvo = () => linhas.filter((l) => filtros.every((f) => f(l)));
    const q = {
      select: (_c?: string, o?: { count?: string; head?: boolean }) => (
        (contar = Boolean(o?.count)),
        q
      ),
      eq: (c: string, v: unknown) => (filtros.push((l) => l[c] === v), q),
      neq: (c: string, v: unknown) => (filtros.push((l) => l[c] !== v), q),
      gte: (c: string, v: string) => (filtros.push((l) => l[c] != null && String(l[c]) >= v), q),
      in: (c: string, vs: unknown[]) => (filtros.push((l) => vs.includes(l[c])), q),
      or: () => q,
      order: () => q,
      limit: () => q,
      maybeSingle: async () => ({ data: alvo()[0] ?? null, error: null }),
      then: (ok: (r: unknown) => unknown) =>
        Promise.resolve(
          contar
            ? { data: null, count: alvo().length, error: null }
            : { data: alvo(), error: null },
        ).then(ok),
    };
    return q;
  };
  return { from } as never;
}

const ORG = "fb640000-0000-4000-8000-000000000001";
const CONTATO = "fb640000-0000-4000-8000-000000000002";
const NEGOCIO = "fb640000-0000-4000-8000-000000000003";
// Hoje às 10h em São Paulo (13h UTC).
const AGORA = new Date("2026-11-04T13:00:00Z");

function tabelas(ligacoes: Linha[]): Record<string, Linha[]> {
  return {
    organizations: [
      {
        id: ORG,
        status: "active",
        timezone: "America/Sao_Paulo",
        settings: {},
        display_name: "Empresa",
      },
    ],
    ai_agents: [{ id: "agente", organization_id: ORG, channel: "voice", is_active: true }],
    voip_trunk_settings: [{ organization_id: ORG, is_active: true }],
    crm_leads: [
      {
        id: NEGOCIO,
        organization_id: ORG,
        contact_id: CONTATO,
        title: "N",
        status: "open",
        stage_id: null,
        owner_user_id: null,
      },
    ],
    contacts: [
      {
        id: CONTATO,
        organization_id: ORG,
        phone_number: "+5511999990000",
        is_blocked: false,
        is_personal: false,
        is_anonymized: false,
        kind: "person",
        consent: {},
        name: "C",
        display_name: null,
      },
    ],
    campaign_suppressions: [],
    voice_calls: ligacoes.map((l) => ({
      organization_id: ORG,
      contact_id: CONTATO,
      provider: "sip",
      direction: "outbound",
      handled_by: "ai",
      end_reason: null,
      ...l,
    })),
  };
}

describe("limite diário da ligação da IA", () => {
  it("⭐ ligação pedida ontem à noite e discada hoje entra na conta de hoje", async () => {
    const db = bancoFalso(
      tabelas([
        {
          id: "ontem",
          created_at: "2026-11-04T00:00:00Z",
          started_at: "2026-11-04T11:00:00Z",
          status: "ended",
        },
      ]),
    );
    const ctx = await carregarContextoParaLigar(db, ORG, NEGOCIO, AGORA);
    expect(ctx.fatos.ligacoesDaIaHoje).toBe(1);
    expect(decidirSePodeLigar(ctx.fatos)).toEqual({ ok: false, motivo: "limite_do_dia" });
  });

  it("ligação discada ontem não conta hoje, mesmo pedida ontem", async () => {
    const db = bancoFalso(
      tabelas([
        {
          id: "ontem",
          created_at: "2026-11-03T15:00:00Z",
          started_at: "2026-11-03T16:00:00Z",
          status: "ended",
        },
      ]),
    );
    const ctx = await carregarContextoParaLigar(db, ORG, NEGOCIO, AGORA);
    expect(ctx.fatos.ligacoesDaIaHoje).toBe(0);
    expect(decidirSePodeLigar(ctx.fatos)).toEqual({ ok: true });
  });

  it("na discagem, a própria linha da fila não conta contra ela", async () => {
    const db = bancoFalso(
      tabelas([
        {
          id: "na-fila",
          created_at: "2026-11-04T00:00:00Z",
          started_at: "2026-11-04T13:00:00Z",
          status: "starting",
        },
      ]),
    );
    const ctx = await carregarContextoParaLigar(db, ORG, NEGOCIO, AGORA, {
      ignorarLigacaoId: "na-fila",
    });
    expect(ctx.fatos.ligacoesDaIaHoje).toBe(0);
  });
});
