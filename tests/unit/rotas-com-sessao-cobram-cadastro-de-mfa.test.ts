import { readFileSync } from "node:fs";

import ts from "typescript";
import { describe, expect, it } from "vitest";

import { arquivosDeCodigo, caminhoRelativo } from "./helpers/varrer-codigo";

/**
 * TODA ROTA COM SESSÃO COBRA A POLÍTICA DE CADASTRO DE MFA
 * (lib/auth/cadastro-de-mfa.ts).
 *
 * Quem a empresa (ou a plataforma) obriga a cadastrar o segundo fator e, passada
 * a carência, não cadastrou recebe 403 `mfa_enrollment_required` em toda rota
 * com sessão de cookie. A pergunta mora em quatro portas, e esta cerca reprova a
 * rota que usa a sessão sem atravessar nenhuma delas:
 *
 *  - `requireRole` (e `resolveAuthDual`, que o chama no ramo do cookie);
 *  - `orgAtivaDaApi`;
 *  - `recusaDeCadastroDeMfaDaSessao` / `recusaSeCadastroDeMfaPendente`, para a
 *    rota que valida o JWT sozinha e deixa a RLS recortar;
 *  - `requirePlatformAdmin*`: o painel da instalação exige `aal2` de quem a
 *    plataforma obriga, e `aal2` só existe com fator.
 *
 * "Usa a sessão" = importa `@/lib/supabase/server` ou `@/lib/auth/server`. A
 * leitura é pelo AST (comentário não conta).
 */
const PORTAS = [
  "requireRole",
  "resolveAuthDual",
  "orgAtivaDaApi",
  "recusaDeCadastroDeMfaDaSessao",
  "recusaSeCadastroDeMfaPendente",
  "requirePlatformAdmin",
  "requirePlatformAdminEscrita",
];

const MODULOS_DE_SESSAO = new Set(["@/lib/supabase/server", "@/lib/auth/server"]);

/** Rotas com sessão que ficam de fora, cada uma com o motivo. Só encolhe. */
const FORA = new Map<string, string>([
  [
    "app/api/v1/admin/impersonate/end/route.ts",
    "é a SAÍDA do acompanhamento: recusar prenderia a sessão dentro dele",
  ],
  [
    "app/api/v1/auth/support/route.ts",
    "diz à tela se há acompanhamento ativo; não lê nem grava dado de empresa",
  ],
  [
    "app/api/v1/system/version/route.ts",
    "a versão instalada; o estado operacional só vai a platform admin, que tem régua própria",
  ],
]);

interface Rota {
  arquivo: string;
  fonte: ts.SourceFile;
}

const ROTAS: Rota[] = arquivosDeCodigo(["app/api"])
  .filter((abs) => abs.endsWith("/route.ts"))
  .map((abs) => {
    const arquivo = caminhoRelativo(abs);
    return {
      arquivo,
      fonte: ts.createSourceFile(arquivo, readFileSync(abs, "utf8"), ts.ScriptTarget.Latest, true, ts.ScriptKind.TS),
    };
  });

function usaSessao(sf: ts.SourceFile): boolean {
  return sf.statements.some(
    (s) =>
      ts.isImportDeclaration(s) &&
      ts.isStringLiteral(s.moduleSpecifier) &&
      MODULOS_DE_SESSAO.has(s.moduleSpecifier.text) &&
      !s.importClause?.isTypeOnly,
  );
}

/** Algum identificador de porta aparece fora de import (chamada ou referência). */
function atravessaPorta(sf: ts.SourceFile): boolean {
  let achou = false;
  const visitar = (n: ts.Node): void => {
    if (achou || ts.isImportDeclaration(n)) return;
    if (ts.isIdentifier(n) && PORTAS.includes(n.text)) {
      achou = true;
      return;
    }
    ts.forEachChild(n, visitar);
  };
  visitar(sf);
  return achou;
}

describe("rota com sessão cobra a política de cadastro de MFA", () => {
  const comSessao = ROTAS.filter((r) => usaSessao(r.fonte));

  it("o instrumento enxerga o terreno (controle positivo)", () => {
    expect(ROTAS.length).toBeGreaterThan(300);
    expect(comSessao.length).toBeGreaterThan(200);
    expect(comSessao.filter((r) => atravessaPorta(r.fonte)).length).toBeGreaterThan(200);
  });

  it("nenhuma rota com sessão fica sem porta", () => {
    const soltas = comSessao
      .filter((r) => !FORA.has(r.arquivo) && !atravessaPorta(r.fonte))
      .map((r) => r.arquivo);
    expect(soltas, "chame requireRole, orgAtivaDaApi ou recusaDeCadastroDeMfaDaSessao").toEqual([]);
  });

  it("a lista de fora não guarda rota que já atravessa uma porta (só encolhe)", () => {
    const mortas = [...FORA.keys()].filter((a) => {
      const r = ROTAS.find((x) => x.arquivo === a);
      return !r || !usaSessao(r.fonte) || atravessaPorta(r.fonte);
    });
    expect(mortas).toEqual([]);
  });
});
