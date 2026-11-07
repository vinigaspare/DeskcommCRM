/**
 * Quem conta a altura da tela desconta as abas do grupo. Sem isso a página rola e o
 * campo de escrever nasce cortado: o E2E mediu 37 px de rolagem na Inbox em 390 px.
 * jsdom não mede layout, então a medida de verdade é `atender-pelo-celular.spec.ts`
 * e a prova no ar; aqui fica só a amarração que impede a conta de voltar a divergir.
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const ler = (p: string) => readFileSync(p, "utf8");

describe("abas do grupo na altura da tela", () => {
  it.each(["components/inbox/InboxLayout.tsx", "app/app/pipelines/[id]/_client.tsx", "app/app/ai/cases/page.tsx"])(
    "%s desconta as faixas e as abas",
    (arquivo) => {
      const conta = ler(arquivo).match(/h-\[calc\(100dvh-[^\]]*3\.5rem[^\]]*\]/)?.[0] ?? "";
      expect(conta).toContain("var(--faixas-de-cima,0px)");
      expect(conta).toContain("var(--abas-do-grupo,0px)");
    },
  );

  it("a altura declarada no CSS é a altura da barra", () => {
    const altura = ler("app/interface-nova.css").match(/\[data-abas-do-grupo\]\) \{\s*--abas-do-grupo: (\d+)px/)?.[1];
    expect(altura).toBeTruthy();
    expect(ler("components/nautilus/MenuNovo.tsx")).toContain(`h-[${altura}px]`);
  });
});
