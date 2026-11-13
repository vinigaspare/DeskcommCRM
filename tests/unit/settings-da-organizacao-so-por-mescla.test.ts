/**
 * `organizations.settings` SÓ SE GRAVA POR MESCLA DE PRIMEIRO NÍVEL.
 *
 * O documento guarda a configuração de muitas telas ao mesmo tempo. Ler tudo,
 * mudar uma chave e regravar o documento inteiro faz dois salvamentos
 * simultâneos de painéis diferentes se apagarem em silêncio: o segundo grava a
 * cópia que leu antes de o primeiro terminar (o caso que importa é ligar a
 * exigência de segundo fator e ela voltar ao estado antigo porque alguém salvou
 * o roteamento no mesmo instante).
 *
 * O caminho certo é `lib/organizacoes/settings.ts`, que chama a função do banco
 * `fn_mesclar_settings_da_organizacao` (migration 9971) com só as chaves de topo
 * que mudaram. Esta cerca reprova escritor novo do documento inteiro:
 *
 *   - pelo supabase-js: `.from("organizations")` seguido de `.update(arg)` em
 *     que `arg` tem a propriedade `settings` (literal, abreviada, ou a variável
 *     cujo objeto a declara ou recebe depois);
 *   - por SQL cru: `update organizations set ... settings =`.
 *
 * O comportamento da mescla (duas escritas simultâneas em chaves diferentes não
 * se perdem) é de Postgres real, em `tests/invariants/lote6-papel-banco.test.ts`.
 */
import { readFileSync } from "node:fs";
import ts from "typescript";
import { describe, expect, it } from "vitest";

import { arquivosDeCodigo, caminhoRelativo } from "./helpers/varrer-codigo";

const RAIZES = ["app", "lib", "workers", "scripts"] as const;

/**
 * Exceções, cada uma com a razão escrita. A lista só encolhe.
 */
const EXCECOES: Record<string, string> = {
  "app/actions/settings/definirServidorMcpExterno.ts":
    "grava o endereço do servidor MCP no jsonb e a chave cifrada nas colunas da mesma linha num update só; " +
    "separar em mescla mais update deixaria um instante com endereço novo e chave velha (ou o contrário), " +
    "e a chave de um servidor seria enviada a outro. Só o administrador da plataforma usa a tela.",
};

function temSettings(obj: ts.ObjectLiteralExpression): boolean {
  return obj.properties.some(
    (p) =>
      (ts.isPropertyAssignment(p) || ts.isShorthandPropertyAssignment(p)) &&
      ((ts.isIdentifier(p.name) && p.name.text === "settings") ||
        (ts.isStringLiteral(p.name) && p.name.text === "settings")),
  );
}

/** A cadeia `a.b().c()` tem `.from("organizations")` antes deste ponto? */
function cadeiaDeOrganizations(expr: ts.Expression): boolean {
  let atual: ts.Expression = expr;
  while (true) {
    if (ts.isCallExpression(atual)) {
      const alvo = atual.expression;
      if (
        ts.isPropertyAccessExpression(alvo) &&
        alvo.name.text === "from" &&
        atual.arguments.length === 1 &&
        ts.isStringLiteral(atual.arguments[0]!) &&
        (atual.arguments[0] as ts.StringLiteral).text === "organizations"
      ) {
        return true;
      }
      atual = alvo;
      continue;
    }
    if (ts.isPropertyAccessExpression(atual)) {
      atual = atual.expression;
      continue;
    }
    if (
      ts.isParenthesizedExpression(atual) ||
      ts.isAwaitExpression(atual) ||
      ts.isNonNullExpression(atual)
    ) {
      atual = atual.expression;
      continue;
    }
    return false;
  }
}

/** O argumento identificador ganha `settings` na declaração ou depois? */
function variavelComSettings(fonte: ts.SourceFile, texto: string, nome: string): boolean {
  let achou = false;
  const visitar = (n: ts.Node): void => {
    if (achou) return;
    if (
      ts.isVariableDeclaration(n) &&
      ts.isIdentifier(n.name) &&
      n.name.text === nome &&
      n.initializer &&
      ts.isObjectLiteralExpression(n.initializer) &&
      temSettings(n.initializer)
    ) {
      achou = true;
      return;
    }
    ts.forEachChild(n, visitar);
  };
  visitar(fonte);
  if (achou) return true;
  const escapado = nome.replace(/[$]/g, "\\$");
  return new RegExp(`\\b${escapado}(\\.settings|\\[["']settings["']\\])\\s*=`).test(texto);
}

function escritoresDoDocumentoInteiro(texto: string, nomeDoArquivo = "x.ts"): number[] {
  const fonte = ts.createSourceFile(
    nomeDoArquivo,
    texto,
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.TSX,
  );
  const linhas: number[] = [];
  const visitar = (n: ts.Node): void => {
    if (
      ts.isCallExpression(n) &&
      ts.isPropertyAccessExpression(n.expression) &&
      n.expression.name.text === "update" &&
      n.arguments.length >= 1 &&
      cadeiaDeOrganizations(n.expression.expression)
    ) {
      let arg = n.arguments[0]!;
      while (
        ts.isAsExpression(arg) ||
        ts.isParenthesizedExpression(arg) ||
        ts.isSatisfiesExpression(arg)
      ) {
        arg = arg.expression;
      }
      const grava =
        (ts.isObjectLiteralExpression(arg) && temSettings(arg)) ||
        (ts.isIdentifier(arg) && variavelComSettings(fonte, texto, arg.text));
      if (grava) linhas.push(fonte.getLineAndCharacterOfPosition(n.getStart()).line + 1);
    }
    ts.forEachChild(n, visitar);
  };
  visitar(fonte);
  const sqlCru = /\bupdate\s+(?:public\.)?"?organizations"?\s+set\b[^;`]*\bsettings\s*=/gi;
  for (const m of texto.matchAll(sqlCru)) {
    linhas.push(texto.slice(0, m.index).split("\n").length);
  }
  return linhas;
}

describe("organizations.settings só por mescla de primeiro nível (9971)", () => {
  const arquivos = arquivosDeCodigo(RAIZES);

  it("controle: a varredura alcança o código e acha o helper", () => {
    const rel = arquivos.map(caminhoRelativo);
    expect(rel.length).toBeGreaterThan(500);
    expect(rel).toContain("lib/organizacoes/settings.ts");
    expect(rel).toContain("app/api/v1/settings/routing/route.ts");
  });

  it("controle: o detector reconhece as formas do documento inteiro", () => {
    expect(
      escritoresDoDocumentoInteiro(
        'await admin.from("organizations").update({ settings: novo }).eq("id", org);',
      ),
    ).toHaveLength(1);
    expect(
      escritoresDoDocumentoInteiro(
        'await db\n  .from("organizations")\n  .update({ settings, ...colunas })\n  .eq("id", o);',
      ),
    ).toHaveLength(1);
    expect(
      escritoresDoDocumentoInteiro(
        'const corpo = { settings: x };\nawait db.from("organizations").update(corpo).eq("id", o);',
      ),
    ).toHaveLength(1);
    expect(
      escritoresDoDocumentoInteiro(
        'const corpo: Record<string, unknown> = {};\ncorpo.settings = x;\nawait db.from("organizations").update(corpo as never).eq("id", o);',
      ),
    ).toHaveLength(1);
    expect(
      escritoresDoDocumentoInteiro(
        "await pool.query(`update public.organizations set settings = $1 where id = $2`, [s, id]);",
      ),
    ).toHaveLength(1);
    // Não é escritor do documento: outra coluna de organizations, ou settings de outra tabela.
    expect(
      escritoresDoDocumentoInteiro(
        'await db.from("organizations").update({ display_name: n }).eq("id", o);',
      ),
    ).toHaveLength(0);
    expect(
      escritoresDoDocumentoInteiro(
        'await db.from("crm_pipelines").update({ settings: s }).eq("id", p);',
      ),
    ).toHaveLength(0);
  });

  it("nenhum arquivo fora do helper regrava o documento inteiro", () => {
    const achados: string[] = [];
    for (const absoluto of arquivos) {
      const rel = caminhoRelativo(absoluto);
      if (rel === "lib/organizacoes/settings.ts" || rel in EXCECOES) continue;
      const texto = readFileSync(absoluto, "utf8");
      if (!texto.includes("organizations")) continue;
      for (const linha of escritoresDoDocumentoInteiro(texto, rel)) achados.push(`${rel}:${linha}`);
    }
    expect(
      achados,
      "Grave `organizations.settings` por `mesclarSettingsDaOrganizacao` ou `gravarSettingsDaOrganizacao` " +
        "(lib/organizacoes/settings.ts), mandando só as chaves de topo que mudam.",
    ).toEqual([]);
  });

  it("cada exceção ainda existe e ainda escreve o documento inteiro (senão sai da lista)", () => {
    for (const rel of Object.keys(EXCECOES)) {
      const texto = readFileSync(rel, "utf8");
      expect(escritoresDoDocumentoInteiro(texto, rel).length, rel).toBeGreaterThan(0);
    }
  });
});
