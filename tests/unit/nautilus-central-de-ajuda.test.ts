// @vitest-environment node
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import { canonizarTipoDeFonte, TIPO_DE_FONTE_POR_ID } from "@/lib/ai/rag/tipos-de-fonte";
import { isPublicPath } from "@/lib/auth/public-paths";
import { TIPO_DA_FONTE } from "@/lib/central-de-ajuda/fonte";
import { artigoSchema, porCategoria, slugDoTitulo, slugLivre, textoParaIa } from "@/lib/central-de-ajuda/regras";

/**
 * Nautilus: a central de ajuda. Um artigo publicado vale na página pública e na
 * base de conhecimento da IA, com o mesmo texto.
 */

describe("o endereço do artigo", () => {
  it("vem do título, sem acento nem pontuação", () => {
    expect(slugDoTitulo("Como remarcar a consulta?")).toBe("como-remarcar-a-consulta");
    expect(slugDoTitulo("  Política de troca & devolução  ")).toBe("politica-de-troca-devolucao");
    expect(slugDoTitulo("???")).toBe("artigo");
  });

  it("título repetido ganha -2, -3", () => {
    expect(slugLivre("horarios", [])).toBe("horarios");
    expect(slugLivre("horarios", ["horarios"])).toBe("horarios-2");
    expect(slugLivre("horarios", ["horarios", "horarios-2"])).toBe("horarios-3");
  });
});

describe("o artigo", () => {
  it("nasce rascunho, na categoria Geral", () => {
    expect(artigoSchema.parse({ titulo: "Horários" })).toEqual({
      titulo: "Horários",
      categoria: "Geral",
      corpo: "",
      publicado: false,
    });
  });

  it("⛔ título vazio não passa", () => {
    expect(artigoSchema.safeParse({ titulo: "  " }).success).toBe(false);
  });

  it("a IA lê título e categoria antes do texto", () => {
    expect(textoParaIa({ titulo: "Horários", categoria: "Atendimento", corpo: " Seg a sex, 8h às 18h " })).toBe(
      "Artigo da central de ajuda: Horários\nCategoria: Atendimento\n\nSeg a sex, 8h às 18h",
    );
  });

  it("a página pública agrupa por categoria, em ordem alfabética", () => {
    const grupos = porCategoria([
      { categoria: "Pagamento", titulo: "Pix" },
      { categoria: "Agenda", titulo: "Remarcar" },
      { categoria: "Agenda", titulo: "Cancelar" },
    ]);
    expect(grupos.map(([c, a]) => [c, a.map((x) => x.titulo)])).toEqual([
      ["Agenda", ["Cancelar", "Remarcar"]],
      ["Pagamento", ["Pix"]],
    ]);
  });
});

describe("a ligação com a IA", () => {
  it("a central é um tipo de material automático que o indexador conhece", () => {
    expect(canonizarTipoDeFonte(TIPO_DA_FONTE)).toBe("central_de_ajuda");
    expect(TIPO_DE_FONTE_POR_ID.get(TIPO_DA_FONTE)?.comoSePreenche).toBe("automatico");
    const indexador = readFileSync(join(__dirname, "..", "..", "workers/rag-indexer.ts"), "utf8");
    expect(indexador).toContain('case "central_de_ajuda":');
    // SEMPRE os publicados inteiros: versão com um artigo só apagaria os outros.
    expect(indexador).toMatch(/from\("help_articles"\)[\s\S]{0,200}\.eq\("publicado", true\)/);
  });
});

describe("a página pública", () => {
  it("é pública só nos dois níveis da central", () => {
    expect(isPublicPath("/ajuda/empresa-alfa")).toBe(true);
    expect(isPublicPath("/ajuda/empresa-alfa/como-remarcar")).toBe(true);
    expect(isPublicPath("/ajuda/empresa-alfa/x/y")).toBe(false);
    expect(isPublicPath("/app/settings/central-de-ajuda")).toBe(false);
  });
});

describe("o banco: migration 9903 × baseline", () => {
  it("o corpo da migration está no baseline, sem diferença", () => {
    const raiz = join(__dirname, "..", "..");
    const migration = readFileSync(join(raiz, "supabase/migrations/20261030010000_9903_central_de_ajuda.sql"), "utf8");
    const baseline = readFileSync(join(raiz, "supabase/baseline.sql"), "utf8");
    expect(baseline.includes(migration.split("\n").slice(2).join("\n"))).toBe(true);
  });
});
