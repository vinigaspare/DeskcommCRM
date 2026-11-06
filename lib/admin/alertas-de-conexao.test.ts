import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  STATUS_DE_CONEXAO_COM_PROBLEMA,
  filtroDeConexaoComProblema,
  mensagemDaConexaoComProblema,
} from "./alertas-de-conexao";

const ROTA = "app/api/v1/admin/dashboard/kpis/route.ts";

describe("alertas de conexão do painel da plataforma", () => {
  it("só procura status que o banco admite", () => {
    const baseline = readFileSync("supabase/baseline.sql", "utf8");
    const check = /channel_sessions_status_check" CHECK \(\("status" = ANY \(ARRAY\[(.+?)\]\)\)\)/.exec(baseline);
    expect(check, "CHECK de status não encontrado no baseline").not.toBeNull();
    const admitidos = [...check![1]!.matchAll(/'([A-Z_]+)'/g)].map((m) => m[1]);
    expect(admitidos.length).toBeGreaterThan(0);
    for (const status of STATUS_DE_CONEXAO_COM_PROBLEMA) expect(admitidos).toContain(status);

    const filtro = filtroDeConexaoComProblema(new Date("2026-11-06T12:00:00.000Z"));
    const usados = [...filtro.matchAll(/status\.eq\.([A-Za-z_]+)/g)].map((m) => m[1]);
    expect(usados.length).toBeGreaterThan(0);
    for (const status of usados) expect(admitidos).toContain(status);
  });

  it("FAILED não vence, e STOPPED só conta nas últimas 24 horas", () => {
    expect(filtroDeConexaoComProblema(new Date("2026-11-06T12:00:00.000Z"))).toBe(
      "status.eq.FAILED,and(status.eq.STOPPED,updated_at.gt.2026-11-05T12:00:00.000Z)",
    );
  });

  it("a mensagem diz o estado e traz o motivo quando há", () => {
    expect(mensagemDaConexaoComProblema("FAILED", null)).toBe("Conexão caiu");
    expect(mensagemDaConexaoComProblema("FAILED", "instagram_token_invalido")).toBe(
      "Conexão caiu: instagram_token_invalido",
    );
    expect(mensagemDaConexaoComProblema("STOPPED", null)).toBe("Conexão parada");
  });

  it("o cartão e a lista usam o mesmo filtro e deixam o canal arquivado de fora", () => {
    const rota = readFileSync(ROTA, "utf8");
    expect(rota.match(/\.or\(filtroDeConexaoComProblema\(agora\)\)/g)).toHaveLength(2);
    expect(rota.match(/\.is\("archived_at", null\)/g)).toHaveLength(2);
    expect(rota).not.toMatch(/ban_suspected|disconnected_unexpected|status\.eq\.disconnected/);
    // channel_sessions tem duas ligações com organizations (a segunda por channel_knobs).
    // Sem o nome da chave o PostgREST recusa com PGRST201, e a lista ficava vazia.
    expect(rota).toContain("organizations!channel_sessions_organization_id_fkey!inner(display_name)");
    expect(rota).toMatch(/if \(wahaAlertsRes\.error\)/);
  });
});
