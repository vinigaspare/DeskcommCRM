import { describe, expect, it } from "vitest";

import { NAV_DESTINATIONS } from "@/lib/navigation/registry";
import { TELAS_DA_INTERFACE_NOVA } from "@/lib/nautilus/menu-novo";

import { CLASSES_DA_COR, COR_NO_MAIS, corNoMais, filtrarNoMais, tituloNoMais } from "./mais-da-area";

/** Os três "Mais" com desenho: Clientes (crm), IA e Resultados (analise). */
const GRUPOS_DO_MAIS = new Set(["crm", "ia", "analise"]);
const HREFS_CONHECIDOS = new Set([
  ...NAV_DESTINATIONS.map((d) => d.href),
  ...TELAS_DA_INTERFACE_NOVA.map((d) => d.href),
]);

describe("o Mais de cada área (revisão visual, lote 3)", () => {
  it("toda tela dos três Mais tem a cor declarada, e não herdada da posição", () => {
    // Tela nova num desses grupos precisa escolher a cor: sem isto ela cairia
    // no azul calada, e o "Mais" voltaria aos poucos a ser todo azul.
    const semCor = NAV_DESTINATIONS.filter((d) => GRUPOS_DO_MAIS.has(d.group) && !(d.href in COR_NO_MAIS)).map(
      (d) => d.href,
    );
    expect(semCor).toEqual([]);
  });

  it("o mapa só nomeia telas que existem", () => {
    const orfas = Object.keys(COR_NO_MAIS).filter((h) => !HREFS_CONHECIDOS.has(h));
    expect(orfas).toEqual([]);
  });

  it("usa as três cores do desenho e o cinza, todas de token", () => {
    expect(new Set(Object.values(COR_NO_MAIS))).toEqual(new Set(["azul", "verde", "ambar", "cinza"]));
    for (const classes of Object.values(CLASSES_DA_COR)) {
      expect(classes).not.toMatch(/#|\[|rgb/);
    }
    expect(corNoMais("/app/tela-que-nao-existe")).toBe("azul");
  });

  it("dá à seção o nome curto do desenho, sem o artigo", () => {
    expect(tituloNoMais("O dia a dia da venda")).toBe("Dia a dia da venda");
    expect(tituloNoMais("Os números do período")).toBe("Números");
    expect(tituloNoMais("O histórico que se consulta")).toBe("Histórico");
    expect(tituloNoMais("Preparar a venda")).toBe("Preparar a venda");
  });

  it("a busca acha sem acento e sem caixa, e some com a seção vazia", () => {
    const secoes = [
      { id: "a", itens: [{ href: "/a", titulo: "Prospecção", descricao: "Busque empresas" }] },
      { id: "b", itens: [{ href: "/b", titulo: "Produtos", descricao: "O catálogo da loja" }] },
    ];
    expect(filtrarNoMais(secoes, "prospeccao").map((s) => s.id)).toEqual(["a"]);
    expect(filtrarNoMais(secoes, "CATALOGO").map((s) => s.id)).toEqual(["b"]);
    expect(filtrarNoMais(secoes, "")).toHaveLength(2);
    expect(filtrarNoMais(secoes, "agenda")).toEqual([]);
  });
});
