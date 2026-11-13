/**
 * A retirada do Google executa a intenção que o banco gravou (migration 9972).
 * O Google é um dublê de `fetch`: nada sai da máquina.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { describe, expect, it, vi } from "vitest";

import { bancoDeMentira } from "@/tests/helpers/banco-de-mentira-da-retirada";

import {
  MAX_TENTATIVAS,
  retirarEventosDoGoogle,
  soltarTokensSemRetiradaPendente,
} from "./retiradas";

const ORG = "fb630000-0000-4000-8000-000000000001";
const CONEXAO = "fb630000-3333-4000-8000-000000000001";
const OUTRA_CONEXAO = "fb630000-3333-4000-8000-000000000002";
const AGORA = new Date("2026-11-13T12:00:00Z");

function retirada(n: number, extra: Record<string, unknown> = {}) {
  return {
    id: `fb630000-5555-4000-8000-${String(n).padStart(12, "0")}`,
    organization_id: ORG,
    connection_id: CONEXAO,
    external_calendar_id: "agenda.atendente@exemplo.test",
    external_event_id: `evento-do-crm-${n}`,
    tentativas: 0,
    proxima_em: "2026-11-13T11:59:00.000Z",
    resultado: null,
    concluida_em: null,
    ...extra,
  };
}

function conexao(extra: Record<string, unknown> = {}) {
  return {
    id: CONEXAO,
    organization_id: ORG,
    status: "healthy",
    oauth_access_token_encrypted: "cifrado:token-de-acesso",
    oauth_refresh_token_encrypted: "cifrado:token-de-renovacao",
    token_expires_at: "2026-11-13T13:00:00.000Z",
    ...extra,
  };
}

/** O Google de mentira: devolve o status pedido e guarda cada chamada. */
function googleQueResponde(status: number) {
  const chamadas: Array<{ url: string; method: string; headers: Record<string, string> }> = [];
  const transport = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
    chamadas.push({
      url: String(url),
      method: init?.method ?? "GET",
      headers: (init?.headers ?? {}) as Record<string, string>,
    });
    return new Response(status === 204 ? null : "{}", { status });
  });
  return { chamadas, transport: transport as unknown as typeof fetch };
}

function db(tabelas: Record<string, Array<Record<string, unknown>>>) {
  const banco = bancoDeMentira(tabelas);
  return { banco, cliente: banco.cliente as SupabaseClient };
}

describe("retirarEventosDoGoogle", () => {
  it("apaga sem avisar convidados e sem exigir versão, e conclui como retirado", async () => {
    const { banco, cliente } = db({
      calendar_google_retiradas: [retirada(1)],
      calendar_connections: [conexao()],
    });
    const google = googleQueResponde(204);
    const resumo = await retirarEventosDoGoogle(cliente, {
      agora: AGORA,
      transport: google.transport,
    });

    expect(google.chamadas).toHaveLength(1);
    const [chamada] = google.chamadas;
    expect(chamada!.method).toBe("DELETE");
    expect(chamada!.url).toContain("/events/evento-do-crm-1?sendUpdates=none");
    expect(chamada!.url).not.toContain("sendUpdates=all");
    expect(chamada!.headers).not.toHaveProperty("If-Match");
    expect(chamada!.headers.authorization).toBe("Bearer token-de-acesso");
    expect(banco.tabelas.calendar_google_retiradas![0]).toMatchObject({ resultado: "retirado" });
    expect(resumo.porOrganizacao.get(ORG)).toMatchObject({ retirados: 1 });
  });

  it("evento que já não está no Google conclui sem erro", async () => {
    const { banco, cliente } = db({
      calendar_google_retiradas: [retirada(1), retirada(2)],
      calendar_connections: [conexao()],
    });
    const google = googleQueResponde(410);
    await retirarEventosDoGoogle(cliente, { agora: AGORA, transport: google.transport });
    expect(banco.tabelas.calendar_google_retiradas!.map((l) => l.resultado)).toEqual([
      "ja_nao_existia",
      "ja_nao_existia",
    ]);
  });

  it("acesso revogado conclui como sem_acesso, sem insistir", async () => {
    const { banco, cliente } = db({
      calendar_google_retiradas: [retirada(1)],
      calendar_connections: [conexao()],
    });
    await retirarEventosDoGoogle(cliente, {
      agora: AGORA,
      transport: googleQueResponde(401).transport,
    });
    expect(banco.tabelas.calendar_google_retiradas![0]).toMatchObject({ resultado: "sem_acesso" });
  });

  it("falha passageira adia com folga, e desiste na última tentativa", async () => {
    const { banco, cliente } = db({
      calendar_google_retiradas: [retirada(1), retirada(2, { tentativas: MAX_TENTATIVAS - 1 })],
      calendar_connections: [conexao()],
    });
    await retirarEventosDoGoogle(cliente, {
      agora: AGORA,
      transport: googleQueResponde(503).transport,
    });
    const [primeira, ultima] = banco.tabelas.calendar_google_retiradas!;
    expect(primeira).toMatchObject({
      tentativas: 1,
      resultado: null,
      proxima_em: "2026-11-13T12:01:00.000Z",
    });
    expect(ultima).toMatchObject({ tentativas: MAX_TENTATIVAS, resultado: "desistiu" });
  });

  it("token vencido é renovado só em memória; sem app OAuth, nada vai ao Google", async () => {
    const vencido = { token_expires_at: "2026-11-13T11:00:00.000Z" };
    const comApp = db({
      calendar_google_retiradas: [retirada(1)],
      calendar_connections: [conexao(vencido)],
    });
    const google = googleQueResponde(204);
    const renovar = vi.fn(async () => ({
      ok: true as const,
      token: {
        access_token: "renovado",
        refresh_token: null,
        scope: [],
        token_type: "Bearer",
        expira_em: "x",
      },
    }));
    await retirarEventosDoGoogle(comApp.cliente, {
      agora: AGORA,
      transport: google.transport,
      renovar,
    });
    expect(renovar).toHaveBeenCalledWith("token-de-renovacao", AGORA);
    expect(google.chamadas[0]!.headers.authorization).toBe("Bearer renovado");
    expect(comApp.banco.escritas.some((e) => e.tabela === "calendar_connections")).toBe(false);

    const semApp = db({
      calendar_google_retiradas: [retirada(1)],
      calendar_connections: [conexao(vencido)],
    });
    const nada = googleQueResponde(204);
    await retirarEventosDoGoogle(semApp.cliente, {
      agora: AGORA,
      transport: nada.transport,
      renovar: async () => null,
    });
    expect(nada.chamadas).toHaveLength(0);
    expect(semApp.banco.tabelas.calendar_google_retiradas![0]).toMatchObject({
      resultado: "sem_acesso",
    });
  });

  it("a rodada do cron respeita a folga; o desconectar leva todas as da conexão", async () => {
    const futura = { proxima_em: "2026-11-13T12:00:30.000Z" };
    const rodada = db({
      calendar_google_retiradas: [
        retirada(1, futura),
        retirada(2, { connection_id: OUTRA_CONEXAO }),
      ],
      calendar_connections: [conexao(), conexao({ id: OUTRA_CONEXAO })],
    });
    const google = googleQueResponde(204);
    await retirarEventosDoGoogle(rodada.cliente, { agora: AGORA, transport: google.transport });
    expect(google.chamadas.map((c) => c.url.includes("evento-do-crm-2"))).toEqual([true]);

    const desconectar = db({
      calendar_google_retiradas: [
        retirada(1, futura),
        retirada(2, { connection_id: OUTRA_CONEXAO }),
      ],
      calendar_connections: [conexao(), conexao({ id: OUTRA_CONEXAO })],
    });
    const outro = googleQueResponde(204);
    await retirarEventosDoGoogle(desconectar.cliente, {
      agora: AGORA,
      transport: outro.transport,
      organizacao: ORG,
      conexoes: [CONEXAO],
    });
    expect(outro.chamadas.map((c) => c.url.includes("evento-do-crm-1"))).toEqual([true]);
  });
});

describe("soltarTokensSemRetiradaPendente", () => {
  it("apaga o token da agenda desconectada que não tem mais retirada; a com pendência guarda", async () => {
    const { banco, cliente } = db({
      calendar_google_retiradas: [retirada(1, { connection_id: OUTRA_CONEXAO })],
      calendar_connections: [
        conexao({ status: "disconnected" }),
        conexao({ id: OUTRA_CONEXAO, status: "disconnected" }),
        conexao({ id: "fb630000-3333-4000-8000-000000000003" }),
      ],
    });
    const soltas = await soltarTokensSemRetiradaPendente(cliente);
    expect(soltas.map((s) => s.id)).toEqual([CONEXAO]);
    const [livre, pendente, viva] = banco.tabelas.calendar_connections!;
    expect(livre).toMatchObject({
      oauth_access_token_encrypted: null,
      oauth_refresh_token_encrypted: null,
    });
    expect(pendente!.oauth_refresh_token_encrypted).toBe("cifrado:token-de-renovacao");
    expect(viva!.oauth_refresh_token_encrypted).toBe("cifrado:token-de-renovacao");
  });
});
