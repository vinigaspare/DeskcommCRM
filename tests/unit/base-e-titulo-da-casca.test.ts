/**
 * BASE E: toda área convertida tem o `<h1>` na casca.
 *
 * Cada etapa de aba tira o `<h1>` das telas dela, porque a casca passa a
 * escrever o título da área. Se a área não entra em `AREAS_COM_TITULO_NA_CASCA`,
 * a casca escreve o título como `<div>` e a página fica SEM título de nível 1.
 * Aconteceu nas Etapas 5 a 8 (Divulgar, IA, Agenda e Resultados): o visual é
 * idêntico, então print e auditoria não acusaram. Esta cerca lê a lista.
 */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import { GRUPOS_NO_TRILHO } from "@/lib/nautilus/menu-novo";

const fonte = readFileSync(join(process.cwd(), "components/nautilus/MenuNovo.tsx"), "utf8");
const trecho =
  /AREAS_COM_TITULO_NA_CASCA[^=]*=\s*new Set<IdDoGrupoNovo>\(\[([\s\S]*?)\]\)/.exec(fonte)?.[1] ??
  "";
const areas = [...trecho.matchAll(/"([a-z]+)"/g)].map((m) => m[1]);

describe("título da área na casca", () => {
  it("a lista existe e foi lida", () => {
    expect(areas.length).toBeGreaterThan(0);
  });

  it.each([...GRUPOS_NO_TRILHO, "ajustes"])("a área %s tem o título como <h1> na casca", (id) => {
    expect(areas).toContain(id);
  });

  it("nenhuma tela dessas áreas escreve um segundo <h1>", () => {
    // Quem escreve a tag numa tela da área logada duplica o título da casca.
    // A crase antes da tag é citação em comentário, e não conta.
    // Toda a área logada: as nove etapas tiraram o título de nível 1 das telas.
    const pastas = ["app/app"];
    const comTitulo: string[] = [];
    const andar = (pasta: string) => {
      for (const item of readdirSync(pasta, { withFileTypes: true })) {
        const caminho = join(pasta, item.name);
        if (item.isDirectory()) andar(caminho);
        else if (caminho.endsWith(".tsx") && !caminho.includes(".test.")) {
          if (/(^|[^`])<h1[ >]/m.test(readFileSync(caminho, "utf8"))) comTitulo.push(caminho);
        }
      }
    };
    for (const pasta of pastas) andar(join(process.cwd(), pasta));
    expect(comTitulo).toEqual([]);
  });
});
