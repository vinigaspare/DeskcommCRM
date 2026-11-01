import { describe, expect, it } from "vitest";

import { NAV_DESTINATIONS } from "@/lib/navigation/registry";

import { ONDE_FAZER, passosFeitos, type FatosDoPrimeiroAcesso } from "./primeiro-acesso";

const vazio: FatosDoPrimeiroAcesso = { canais: [], membros: 1, convites: 0, funis: 0, agentes: [] };
const agenteLigado = { published_version_id: "v1", is_active: true, paused_at: null, archived_at: null };

describe("o primeiro acesso", () => {
  it("empresa nova: nada feito", () => {
    expect(passosFeitos(vazio)).toEqual({ whatsapp: false, equipe: false, funil: false, ia: false });
  });

  it("só WhatsApp funcionando conta; e-mail, chat do site e WhatsApp parado não", () => {
    expect(passosFeitos({ ...vazio, canais: [{ provider: "email", status: "WORKING" }, { provider: "site", status: "WORKING" }] }).whatsapp).toBe(false);
    expect(passosFeitos({ ...vazio, canais: [{ provider: "waha", status: "STARTING" }] }).whatsapp).toBe(false);
    expect(passosFeitos({ ...vazio, canais: [{ provider: "waha", status: "WORKING" }] }).whatsapp).toBe(true);
  });

  it("equipe: outra pessoa na empresa ou um convite feito", () => {
    expect(passosFeitos({ ...vazio, membros: 2 }).equipe).toBe(true);
    expect(passosFeitos({ ...vazio, convites: 1 }).equipe).toBe(true);
  });

  it("IA só conta publicada, ligada, sem pausa e não arquivada", () => {
    expect(passosFeitos({ ...vazio, agentes: [agenteLigado] }).ia).toBe(true);
    expect(passosFeitos({ ...vazio, agentes: [{ ...agenteLigado, published_version_id: null }] }).ia).toBe(false);
    expect(passosFeitos({ ...vazio, agentes: [{ ...agenteLigado, is_active: false }] }).ia).toBe(false);
    expect(passosFeitos({ ...vazio, agentes: [{ ...agenteLigado, paused_at: "2026-10-31T10:00:00Z" }] }).ia).toBe(false);
  });

  it("cada passo leva a uma tela que existe", () => {
    const catalogo = new Set(NAV_DESTINATIONS.map((d) => d.href));
    for (const href of Object.values(ONDE_FAZER)) expect(catalogo.has(href), href).toBe(true);
  });
});
