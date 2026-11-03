import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: vi.fn() }));
vi.mock("@/lib/audit", () => ({ audit: vi.fn() }));

import { criarAutomacaoDeModelo } from "./automacao-de-modelo";
import { ITENS_DA_CONFIGURACAO, itensFeitos, montarConfiguracao, type FatosDaConfiguracao } from "./configuracao-guiada";

const vazia: FatosDaConfiguracao = {
  canais: [],
  membros: 1,
  convites: 0,
  horarios: [{ schedule: {} }],
  funis: 0,
  tiposDeAgenda: 0,
  agentes: [],
  fontesDeConhecimento: 0,
  automacoesLigadas: 0,
  metas: 0,
  contatos: 0,
};

describe("configuração guiada", () => {
  it("empresa recém-criada: nada feito, e a linha de horário vazia do banco não conta como horário", () => {
    const c = montarConfiguracao(itensFeitos(vazia));
    expect(c.feitos).toBe(0);
    expect(c.total).toBe(ITENS_DA_CONFIGURACAO.length);
    expect(c.itens.filter((i) => i.essencial).map((i) => i.id)).toEqual(["whatsapp", "equipe", "funil", "agente"]);
  });

  it("cada item marca pelo que existe no banco", () => {
    const f = itensFeitos({
      ...vazia,
      canais: [{ provider: "waha", status: "WORKING" }],
      convites: 1,
      horarios: [{ schedule: { seg: [["09:00", "18:00"]] } }],
      funis: 1,
      tiposDeAgenda: 2,
      agentes: [{ published_version_id: "v", is_active: true, paused_at: null, archived_at: null }],
      fontesDeConhecimento: 1,
      automacoesLigadas: 1,
      metas: 1,
      contatos: 10,
    });
    expect(Object.values(f).every(Boolean)).toBe(true);
  });

  it("número desconectado e agente desligado não contam", () => {
    const f = itensFeitos({
      ...vazia,
      canais: [{ provider: "waha", status: "SCAN_QR_CODE" }],
      agentes: [{ published_version_id: "v", is_active: false, paused_at: null, archived_at: null }],
    });
    expect([f.whatsapp, f.agente]).toEqual([false, false]);
  });
});

describe("automação a partir de modelo", () => {
  const semBanco = { from: () => { throw new Error("não devia ler o banco"); } };

  it("modelo que manda mensagem e veio sem número é recusado antes de gravar, dizendo o que falta", async () => {
    const r = await criarAutomacaoDeModelo(semBanco as never, {
      orgId: "o",
      modeloId: "faltou-remarcar",
      ator: { userId: null },
      requestId: "r",
    });
    expect(r).toMatchObject({ ok: false });
    expect((r as { motivo: string }).motivo).toContain("número");
  });

  it("modelo desconhecido diz quais existem", async () => {
    const r = await criarAutomacaoDeModelo(semBanco as never, { orgId: "o", modeloId: "x", ator: { userId: null }, requestId: "r" });
    expect((r as { motivo: string }).motivo).toContain("negocio-ganho");
  });
});
