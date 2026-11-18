import { describe, expect, it } from "vitest";

import { NAV_DESTINATIONS } from "@/lib/navigation/registry";

import { GRUPOS_NOVOS, MAXIMO_DE_ABAS, TELAS_DA_INTERFACE_NOVA, abaDaPagina, abasVisiveis, grupoDaPagina, montarMenuNovo, telaNoMais } from "./menu-novo";

describe("menu da interface nova", () => {
  const menu = montarMenuNovo(NAV_DESTINATIONS);

  it("nenhum destino do catálogo some: cada um mora em exatamente um grupo", () => {
    const todos = menu.flatMap((g) => g.itens.map((d) => d.href));
    expect(new Set(todos).size).toBe(todos.length);
    expect(new Set(todos)).toEqual(
      new Set([...NAV_DESTINATIONS, ...TELAS_DA_INTERFACE_NOVA].map((d) => d.href)),
    );
  });

  it("todo href nomeado num grupo existe no catálogo", () => {
    const catalogo = new Set([...NAV_DESTINATIONS, ...TELAS_DA_INTERFACE_NOVA].map((d) => d.href));
    for (const g of GRUPOS_NOVOS) for (const h of g.hrefs) expect(catalogo.has(h), h).toBe(true);
  });

  it("respeita o que o papel vê: grupo sem destino visível não aparece", () => {
    const soInbox = montarMenuNovo(NAV_DESTINATIONS.filter((d) => d.href === "/app/inbox"));
    expect(soInbox.map((g) => g.id)).toEqual(["inicio", "conversas"]);
    expect(soInbox[0]!.href).toBe("/app/inicio");
    expect(soInbox[1]!.href).toBe("/app/inbox");
  });

  it("acha o grupo e a aba da página aberta", () => {
    expect(grupoDaPagina("/app/leads/123", menu)?.id).toBe("clientes");
    expect(grupoDaPagina("/app/ai/agents/abc", menu)?.id).toBe("ia");
    expect(grupoDaPagina("/app/ai/evolution", menu)?.id).toBe("resultados");
    expect(grupoDaPagina("/app/settings/marca", menu)?.id).toBe("ajustes");
    expect(grupoDaPagina("/app/agenda/avisos", menu)?.id).toBe("agenda");
    expect(grupoDaPagina("/app/ai/knowledge/revisao", menu)?.id).toBe("ia");
    expect(grupoDaPagina("/app/calls/campanhas", menu)?.id).toBe("clientes");
    expect(grupoDaPagina("/app/agencia", menu)?.id).toBe("ajustes");
    const clientes = menu.find((g) => g.id === "clientes")!;
    expect(abaDaPagina("/app/tasks/planos", clientes)).toBe("/app/tasks/planos");
    expect(abaDaPagina("/app/tasks", clientes)).toBe("/app/tasks");
    expect(abaDaPagina("/app/pipelines/abc", clientes)).toBe("/app/kanban");
    expect(abaDaPagina("/app/leads/abc", clientes)).toBe("/app/kanban");
  });

  it("Ajustes não é depósito: só cai lá destino com prefixo de Ajustes", () => {
    // Destino que nenhum grupo nomeia vai para Ajustes por falta de casa, e o
    // menu passa a acender Ajustes numa tela de outro grupo (a revisão do
    // acervo, achada na prova do lote 7). Tela nova entra no grupo dela.
    const def = GRUPOS_NOVOS.find((g) => g.id === "ajustes")!;
    const ajustes = menu.find((g) => g.id === "ajustes")!;
    const semCasa = ajustes.itens
      .map((d) => d.href)
      .filter((h) => !(def.prefixos ?? []).some((p) => h === p || h.startsWith(`${p}/`)));
    expect(semCasa).toEqual([]);
  });

  it("limita as abas, e a tela aberta que ficou de fora acende o Mais em vez de ganhar aba", () => {
    const ia = menu.find((g) => g.id === "ia")!;
    expect(abasVisiveis(ia, "/app/ai/agents")).toHaveLength(ia.maximoDeAbas);
    expect(telaNoMais(ia, "/app/ai/agents")).toBeNull();
    const ultima = ia.itens.at(-1)!.href;
    const abas = abasVisiveis(ia, ultima);
    expect(abas).toHaveLength(ia.maximoDeAbas);
    expect(abas.map((d) => d.href)).not.toContain(ultima);
    expect(telaNoMais(ia, ultima)?.href).toBe(ultima);
    const ajustes = menu.find((g) => g.id === "ajustes")!;
    expect(abasVisiveis(ajustes, "/app/settings/marca").map((d) => d.href)).toEqual(["/app/settings/marca"]);
    expect(abasVisiveis(ajustes, null)).toEqual([]);
  });

  it("base E: a Nuvemshop e o canal oficial moram em Conexões, sem aba própria", () => {
    const conversas = menu.find((g) => g.id === "conversas")!;
    // Continua no grupo (nada some do menu inteiro), mas não é aba.
    expect(conversas.itens.map((d) => d.href)).toContain("/app/integrations/nuvemshop");
    expect(abasVisiveis(conversas, "/app/inbox").map((d) => d.href)).toEqual(["/app/inbox", "/app/equipe", "/app/templates", "/app/connections"]);
    // Abertas, acendem Conversas e a aba Conexões, mesmo com endereço de Ajustes.
    for (const endereco of ["/app/integrations/nuvemshop", "/app/settings/canal-oficial", "/app/settings/templates"]) {
      expect(grupoDaPagina(endereco, menu)?.id, endereco).toBe("conversas");
      expect(abaDaPagina(endereco, conversas), endereco).toBe("/app/connections");
      expect(abasVisiveis(conversas, abaDaPagina(endereco, conversas)).map((d) => d.href)).not.toContain("/app/integrations/nuvemshop");
    }
    // O resto de Ajustes continua em Ajustes.
    expect(grupoDaPagina("/app/settings/tags", menu)?.id).toBe("ajustes");
  });

  it("base E: quem não alcança Conexões continua vendo o canal oficial como tela de Ajustes", () => {
    const semConexoes = montarMenuNovo(NAV_DESTINATIONS.filter((d) => d.href !== "/app/connections"));
    expect(grupoDaPagina("/app/settings/canal-oficial", semConexoes)?.id).toBe("ajustes");
  });

  it("dá nome de gente para a tela técnica", () => {
    const divulgar = menu.find((g) => g.id === "divulgar")!;
    expect(divulgar.itens.find((d) => d.href === "/app/webhooks")?.label).toBe("Automações");
  });
});
