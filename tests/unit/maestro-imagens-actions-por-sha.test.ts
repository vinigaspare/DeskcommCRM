/**
 * O WORKFLOW QUE PUBLICA AS IMAGENS DO SERVIDOR NÃO RODA ACTION POR TAG.
 *
 * `maestro-imagens.yml` tem `packages: write` e passa o GITHUB_TOKEN ao login do
 * GHCR: ele publica as imagens `nautilus-*` que o servidor roda. Uma action
 * referenciada por tag (`@v7`) roda o código para onde a tag apontar no dia, e
 * quem mover a tag ganha o poder de publicar. Pelo SHA completo do commit, com a
 * versão em comentário, a action só muda por PR (o Dependabot de github-actions
 * atualiza os dois juntos).
 *
 * Regex estreito e CONTROLE POSITIVO: sem contar os `uses:`, um regex que parou
 * de casar deixaria o teste verde vigiando nada.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

const ARQUIVO = join(process.cwd(), ".github/workflows/maestro-imagens.yml");
const texto = readFileSync(ARQUIVO, "utf8");
const usos = [...texto.matchAll(/^\s*(?:-\s+)?uses:\s*(\S+)(.*)$/gm)].map((m) => ({
  ref: m[1]!,
  resto: m[2]!,
}));

describe("maestro-imagens.yml", () => {
  it("CONTROLE: acha as actions do job (checkout, login, buildx, build-push, upload)", () => {
    expect(usos.length).toBeGreaterThanOrEqual(5);
  });

  it("toda action vai pelo SHA de 40 caracteres, com a versão em comentário", () => {
    const porTag = usos.filter((u) => !/@[0-9a-f]{40}$/.test(u.ref));
    expect(porTag.map((u) => u.ref)).toEqual([]);
    const semVersao = usos.filter((u) => !/#\s*v\d+\.\d+\.\d+/.test(u.resto));
    expect(semVersao.map((u) => u.ref)).toEqual([]);
  });

  it("o resumo do job mostra o digest de cada imagem, que é o que o servidor fixa", () => {
    expect(texto).toMatch(/id:\s*push/);
    expect(texto).toContain("steps.push.outputs.digest");
    expect(texto).toContain("GITHUB_STEP_SUMMARY");
  });
});
