/**
 * NAUTILUS: o cabeçalho da área (`CabecalhoDoGrupo`) fica entre o topo e o
 * conteúdo. As telas que ocupam a altura inteira (Inbox, quadro do funil, Casos)
 * precisam descontá-lo, senão a página ganha uma segunda rolagem. O nome da
 * variável (`--abas-do-grupo`) vem das abas sublinhadas que o cabeçalho substituiu
 * na Etapa 1 da base E.
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const ler = (p: string) => readFileSync(p, "utf8");

describe("cabeçalho da área na altura da tela", () => {
  it.each(["components/inbox/InboxLayout.tsx", "app/app/pipelines/[id]/_client.tsx", "app/app/ai/cases/page.tsx", "app/app/webhooks/automacoes/[id]/page.tsx"])(
    "%s desconta as faixas e o cabeçalho",
    (arquivo) => {
      const conta = ler(arquivo).match(/h-\[calc\(100dvh-[^\]]*3\.5rem[^\]]*\]/)?.[0] ?? "";
      expect(conta).toContain("var(--faixas-de-cima,0px)");
      expect(conta).toContain("var(--abas-do-grupo,0px)");
    },
  );

  describe("cada altura declarada no CSS é a altura que o componente desenha", () => {
    const css = ler("app/interface-nova.css");
    const componente = ler("components/nautilus/CabecalhoDaTela.tsx");
    const alturaNoCss = (regra: RegExp) => css.match(regra)?.[1];

    it("celular com abas: a linha do título e a linha das abas", () => {
      const altura = alturaNoCss(/\n(?:html:root:has\(\[data-abas-do-grupo\]\)) \{\s*--abas-do-grupo: (\d+)px/);
      expect(altura).toBeTruthy();
      expect(componente).toContain(`comAbas: "h-[${altura}px]"`);
    });

    it("celular sem abas: só a linha do título", () => {
      const altura = alturaNoCss(/\[data-abas-do-grupo="so-titulo"\]\) \{\s*--abas-do-grupo: (\d+)px/);
      expect(altura).toBeTruthy();
      expect(componente).toContain(`soTitulo: "h-[${altura}px]"`);
    });

    it("computador: uma linha só, a partir de `md`", () => {
      const altura = alturaNoCss(/@media \(min-width: 48rem\) \{\s*html:root:has\(\[data-abas-do-grupo\]\) \{\s*--abas-do-grupo: (\d+)px/);
      expect(altura).toBeTruthy();
      expect(componente).toContain(`computador: "md:h-[${altura}px]"`);
    });

    it("quem publica a altura é o marcador do cabeçalho da casca", () => {
      expect(componente).toContain('"data-abas-do-grupo": marcador');
      expect(ler("components/nautilus/MenuNovo.tsx")).toMatch(/marcador=\{abas\.length > 0 \? "com-abas" : "so-titulo"\}/);
    });
  });
});
