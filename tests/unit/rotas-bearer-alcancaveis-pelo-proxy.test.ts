import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

import { isPublicPath } from "@/lib/auth/public-paths";

/**
 * TODA ROTA QUE CHAMA `resolveAuthDual` TEM ENTRADA EM `PUBLIC_PATHS`.
 *
 * O `proxy.ts` roda antes de qualquer handler e só reconhece cookie. Sem a
 * entrada em `lib/auth/public-paths.ts`, todo Bearer sem cookie leva 401 do
 * proxy, e o ramo de token do `resolveAuthDual` vira código que nenhuma chamada
 * alcança. Pior: com cookie e Bearer juntos o proxy deixa passar e o handler
 * toma o ramo do token, uma identidade que a tela nunca quis usar.
 *
 * Achado no 6.7 do Nautilus (03/11/2026): quatro rotas estavam assim
 * (`agenda/servicos/atualizar`, `conversations/[id]/notes/media`,
 * `conversations/[id]/drafts/consume`, `prospecting/importar`). As quatro só
 * servem à tela e passaram a usar `requireRole`. A regra daqui em diante: rota
 * que aceita Bearer ganha a entrada; rota que não aceita não chama
 * `resolveAuthDual`.
 *
 * A varredura é viva: lê toda `route.ts` de `app/api/v1/` e monta um caminho de
 * exemplo trocando cada segmento dinâmico por um UUID, que é a forma que as
 * entradas ancoradas exigem.
 */
const RAIZ = process.cwd();
const BASE = path.join(RAIZ, "app/api/v1");
const UUID = "11111111-2222-4333-8444-555555555555";

const rotasBearer = (readdirSync(BASE, { recursive: true }) as string[])
  .filter((rel) => path.basename(rel) === "route.ts")
  .map((rel) => path.posix.join("app/api/v1", rel.split(path.sep).join("/")))
  .filter((rel) => readFileSync(path.join(RAIZ, rel), "utf8").includes("resolveAuthDual("))
  .sort();

function caminhoDeExemplo(rel: string): string {
  return (
    "/" +
    path.posix
      .dirname(rel)
      .replace(/^app\//, "")
      .split("/")
      .map((seg) => (/^\[.+\]$/.test(seg) ? UUID : seg))
      .join("/")
  );
}

describe("rotas com resolveAuthDual são alcançáveis por Bearer", () => {
  it("a varredura acha as rotas (controle de vacuidade)", () => {
    expect(rotasBearer.length).toBeGreaterThanOrEqual(15);
  });

  it("o caminho de exemplo bate com o formato das entradas", () => {
    expect(caminhoDeExemplo("app/api/v1/conversations/[id]/drafts/route.ts")).toBe(
      `/api/v1/conversations/${UUID}/drafts`,
    );
  });

  it.each(rotasBearer)("%s tem entrada em PUBLIC_PATHS", (rel) => {
    const caminho = caminhoDeExemplo(rel);
    expect(
      isPublicPath(caminho),
      `${caminho}: chama resolveAuthDual mas o proxy recusa Bearer antes do handler. ` +
        "Acrescente a entrada em lib/auth/public-paths.ts ou troque por requireRole.",
    ).toBe(true);
  });

  it.each([
    "/api/v1/agenda/servicos/atualizar",
    `/api/v1/conversations/${UUID}/notes/media`,
    `/api/v1/conversations/${UUID}/drafts/consume`,
    "/api/v1/prospecting/importar",
  ])("%s segue só da sessão", (caminho) => {
    expect(isPublicPath(caminho)).toBe(false);
  });
});
