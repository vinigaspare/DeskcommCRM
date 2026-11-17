/**
 * A moldura das telas de acesso (base E): um cartão só, sem borda, e links e
 * caixas de marcar com 44px para o dedo. Só desenho: nenhuma regra de acesso
 * mora na moldura.
 */
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import {
  AVISO_DE_ERRO,
  LINHA_DE_MARCAR,
  LINK_DE_ACESSO,
  MolduraDeAcesso,
} from "@/components/auth/MolduraDeAcesso";

describe("moldura das telas de acesso", () => {
  it("põe o conteúdo num cartão branco, com sombra e sem borda", () => {
    const html = renderToStaticMarkup(
      <MolduraDeAcesso>
        <p>conteúdo</p>
      </MolduraDeAcesso>,
    );
    expect(html).toMatch(/^<div class="[^"]*min-h-dvh[^"]*bg-background/);
    const cartao = html.match(/<div class="([^"]*rounded-xl[^"]*)"/)?.[1] ?? "";
    expect(cartao).toContain("bg-surface");
    expect(cartao).toContain("shadow-sm");
    expect(cartao).toContain("max-w-md");
    expect(cartao).not.toMatch(/\bborder\b/);
    expect(html).toContain("<p>conteúdo</p>");
  });

  it("vira o conteúdo principal quando a página não tem outra casca", () => {
    const html = renderToStaticMarkup(<MolduraDeAcesso principal>x</MolduraDeAcesso>);
    expect(html.startsWith("<main ")).toBe(true);
  });

  it("link e caixa de marcar têm 44px de altura, e o aviso não usa borda", () => {
    expect(LINK_DE_ACESSO).toContain("min-h-11");
    expect(LINK_DE_ACESSO).toContain("text-accent");
    expect(LINHA_DE_MARCAR).toContain("min-h-11");
    expect(AVISO_DE_ERRO).not.toMatch(/\bborder/);
  });
});
