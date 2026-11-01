import { describe, expect, it } from "vitest";

import { MODULOS_OPCIONAIS } from "@/lib/instalacao/modulos";
import { NAV_DESTINATIONS, hubSections } from "@/lib/navigation/registry";
import { CAPACIDADES_DA_ORGANIZACAO } from "@/lib/organizacao/capacidades";

import { GRUPO_DO_AJUSTE, PALAVRAS_DO_AJUSTE, agruparAjustes, casaComABusca } from "./indice-de-ajustes";

const doHub = () =>
  hubSections("organizacao", true, "admin", undefined, MODULOS_OPCIONAIS, CAPACIDADES_DA_ORGANIZACAO).flatMap((s) =>
    s.items.map((d) => d.href),
  );

describe("o índice de Configurações", () => {
  it("reagrupa tudo o que o hub mostra, sem perder nem repetir tela", () => {
    const antes = doHub();
    const grupos = agruparAjustes([...antes, "/app/connections"]);
    const depois = grupos.flatMap((g) => g.hrefs);
    expect(new Set(depois)).toEqual(new Set([...antes, "/app/connections"]));
    expect(depois).toHaveLength(antes.length + 1);
    expect(grupos.map((g) => g.id)).toEqual(["conta", "empresa", "canais", "equipe", "cobranca", "avancado"]);
    expect(grupos.at(-1)?.recolhido).toBe(true);
  });

  it("canais juntos, e o técnico no avançado", () => {
    const grupos = agruparAjustes(doHub());
    const de = (id: string) => grupos.find((g) => g.id === id)?.hrefs ?? [];
    expect(de("canais")).toEqual(expect.arrayContaining(["/app/settings/email", "/app/settings/instagram", "/app/settings/chat-do-site"]));
    expect(de("avancado")).toEqual(expect.arrayContaining(["/app/settings/api-tokens", "/app/settings/servidor-mcp-externo"]));
  });

  it("tela sem grupo cai no avançado, e grupo vazio não aparece", () => {
    expect(agruparAjustes(["/app/settings/tela-nova"])).toEqual([
      { id: "avancado", titulo: "Avançado", recolhido: true, hrefs: ["/app/settings/tela-nova"] },
    ]);
  });

  it("todo endereço do mapa existe no catálogo", () => {
    const catalogo = new Set(NAV_DESTINATIONS.map((d) => d.href));
    for (const h of Object.keys(GRUPO_DO_AJUSTE)) expect(catalogo.has(h), h).toBe(true);
  });

  it("a busca ignora acento e caixa e exige todas as palavras", () => {
    expect(casaComABusca("NOTIFICACOES", "Notificações", "Por onde ser avisado")).toBe(true);
    expect(casaComABusca("whats numero", "Conexões", "O número de WhatsApp da empresa")).toBe(true);
    expect(casaComABusca("whats boleto", "Conexões", "O número de WhatsApp da empresa")).toBe(false);
    expect(casaComABusca("  ", "qualquer")).toBe(true);
  });

  it("as palavras de busca acham o que o nome não diz (senha → Segurança)", () => {
    expect(casaComABusca("senha", "Segurança", "Verificação em duas etapas")).toBe(false);
    expect(casaComABusca("senha", "Segurança", "Verificação em duas etapas", PALAVRAS_DO_AJUSTE["/app/settings/security"]!)).toBe(true);
    const catalogo = new Set(NAV_DESTINATIONS.map((d) => d.href));
    for (const h of Object.keys(PALAVRAS_DO_AJUSTE)) expect(catalogo.has(h), h).toBe(true);
  });
});
