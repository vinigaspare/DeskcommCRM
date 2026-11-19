import { describe, expect, it } from "vitest";

import { MODULOS_OPCIONAIS } from "@/lib/instalacao/modulos";
import { NAV_DESTINATIONS, hubSections } from "@/lib/navigation/registry";
import { CAPACIDADES_DA_ORGANIZACAO } from "@/lib/organizacao/capacidades";
import { TELAS_DA_INTERFACE_NOVA } from "@/lib/nautilus/menu-novo";

import { AVANCADO_DA_IA, MONTAR_O_AGENTE, reagruparHubDaIa } from "./hub-da-ia";

/** Admin com todos os módulos ligados: o hub mais cheio que existe. */
const cheio = () =>
  hubSections("ia", false, "admin", undefined, MODULOS_OPCIONAIS, CAPACIDADES_DA_ORGANIZACAO);
const acompanhar = TELAS_DA_INTERFACE_NOVA.find((d) => d.href === "/app/ai/acompanhar")!;

describe("o Tudo de IA da interface nova", () => {
  it("o admin vê montar, acompanhar e o avançado recolhido, sem perder nenhuma tela", () => {
    const secoes = cheio();
    const antes = new Set(secoes.flatMap((s) => s.items.map((d) => d.href)));
    const depois = reagruparHubDaIa(secoes, acompanhar);
    expect(depois.map((s) => s.section)).toEqual([
      "Montar o agente",
      "Acompanhar e decidir",
      "Avançado",
    ]);
    expect(depois.find((s) => s.section === "Avançado")?.recolhida).toBe(true);
    expect(depois[1]!.items[0]!.href).toBe("/app/ai/acompanhar");
    const hrefs = depois
      .flatMap((s) => s.items.map((d) => d.href))
      .filter((h) => h !== "/app/ai/acompanhar");
    expect(new Set(hrefs)).toEqual(antes);
    expect(hrefs).toHaveLength(antes.size);
  });

  it("provedores, credenciais, roteadores e memória ficam no avançado", () => {
    const depois = reagruparHubDaIa(cheio(), acompanhar);
    const avancado = depois.find((s) => s.section === "Avançado")!.items.map((d) => d.href);
    for (const h of [
      "/app/ai/providers",
      "/app/ai/credentials",
      "/app/ai/routers",
      "/app/ai/memory",
    ]) {
      expect(avancado, h).toContain(h);
    }
  });

  it("toda tela citada nos grupos existe no catálogo", () => {
    const catalogo = new Set(NAV_DESTINATIONS.map((d) => d.href));
    for (const h of [...MONTAR_O_AGENTE, ...AVANCADO_DA_IA]) expect(catalogo.has(h), h).toBe(true);
  });

  it("o hub chama Propostas pelo mesmo nome da trilha", () => {
    const depois = reagruparHubDaIa(cheio(), acompanhar);
    const item = depois.flatMap((s) => s.items).find((d) => d.href === "/app/ai/proposals");
    if (item) expect(item.label).toBe("Sugestões da IA");
  });

  it("sem a tela de acompanhar (papel sem acesso), a seção segue com o resto", () => {
    const depois = reagruparHubDaIa(cheio(), null);
    expect(depois.flatMap((s) => s.items).some((d) => d.href === "/app/ai/acompanhar")).toBe(false);
  });
});
