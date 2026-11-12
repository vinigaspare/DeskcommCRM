import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

/**
 * VARREDURA: o cliente da SESSÃO não lê segredo de `channel_sessions`.
 *
 * Desde a migration 9958 a sessão só tem SELECT por coluna nessa tabela: o
 * token da URL de entrada (`webhook_path_token`), a URL registrada na Meta
 * (`meta_webhook_override_uri`) e toda coluna `*_encrypted` ficam de fora. Um
 * `select` do cliente da sessão que peça uma delas, ou `*`, não devolve linha
 * nenhuma: o PostgREST responde "permission denied", e a tela que esperava a
 * lista mostra vazio sem aviso, ou a rota responde 404 para um canal que existe.
 * Quem lê essas colunas é o cliente de serviço, com a empresa resolvida da
 * sessão.
 *
 * A varredura acha, em `app/`, `lib/`, `hooks/` e `components/`, toda variável
 * criada pelo `createClient` da sessão (servidor ou navegador) e confere o
 * `select` de cada `.from("channel_sessions")` dela, e os embutidos de
 * `channel_sessions(...)` em consultas de outras tabelas. Colunas passadas por
 * constante são resolvidas pelo nome. Não cobre função que recebe o cliente por
 * parâmetro: essas foram conferidas à mão na 9958 e leem só colunas comuns.
 */

const RAIZ = path.resolve(__dirname, "..", "..");
const SEGREDO = /\bwebhook_path_token\b|\bmeta_webhook_override_uri\b|\b\w+_encrypted\b|(^|[\s,(])\*([\s,)]|$)/;

function arquivos(): string[] {
  return execFileSync("git", ["ls-files", "app", "lib", "hooks", "components"], { cwd: RAIZ, encoding: "utf8" })
    .split("\n")
    .filter((f) => /\.(ts|tsx)$/.test(f) && !/\.(test|spec)\.(ts|tsx)$/.test(f));
}

/** `export const NOME = "..."` de todo o código, para resolver colunas passadas por constante. */
function constantesExportadas(lista: string[]): Map<string, string> {
  const mapa = new Map<string, string>();
  for (const f of lista) {
    const s = fs.readFileSync(path.join(RAIZ, f), "utf8");
    for (const m of s.matchAll(/export const (\w+)\s*=\s*(["'`])([\s\S]*?)\2/g)) mapa.set(m[1]!, m[3]!);
  }
  return mapa;
}

/** Variáveis do arquivo que guardam o cliente da sessão. */
function clientesDaSessao(s: string): Set<string> {
  const nomes = new Set<string>();
  const importaSessao =
    /from\s+["']@\/lib\/supabase\/(server|browser)["']/.test(s) && /\bcreateClient\b/.test(s);
  if (!importaSessao) return nomes;
  for (const m of s.matchAll(/(?:const|let)\s+(\w+)\s*=\s*(?:await\s+)?createClient\(\s*\)/g)) nomes.add(m[1]!);
  return nomes;
}

/** O argumento do primeiro `.select(` depois de `inicio`, até o fim da instrução. */
function argumentoDoSelect(s: string, inicio: number): string | null {
  const fim = s.indexOf(";", inicio);
  const trecho = s.slice(inicio, fim < 0 ? undefined : Math.min(fim, inicio + 1500));
  const m = trecho.match(/\.select\(\s*([\s\S]*?)\)\s*(?:\.|$|;)/);
  if (!m) return null;
  return m[1]!.trim();
}

function resolver(arg: string, s: string, exportadas: Map<string, string>): string[] {
  // `.select()` sem argumento depois de insert/update devolve `*`.
  if (arg === "") return ["*"];
  const literal = arg.match(/^(["'`])([\s\S]*?)\1/);
  if (literal) {
    const texto = literal[2]!;
    // Template com constante interpolada: resolve cada `${NOME}`.
    const partes = [texto];
    for (const i of texto.matchAll(/\$\{(\w+)\}/g)) partes.push(...resolver(i[1]!, s, exportadas));
    return partes;
  }
  const nome = arg.match(/^(\w+)/)?.[1];
  if (!nome) return [arg];
  const local = s.match(new RegExp(`const ${nome}\\s*=\\s*(["'\`])([\\s\\S]*?)\\1`));
  if (local) return [local[2]!];
  if (exportadas.has(nome)) return [exportadas.get(nome)!];
  // Parâmetro de uma função local (o padrão `buscar(colunas)`): vale cada literal
  // passado a uma chamada de um argumento só no mesmo arquivo.
  return [...s.matchAll(/\w+\(\s*(["'`])([^"'`]*?)\1\s*\)/g)].map((m) => m[2]!);
}

function achados(): string[] {
  const lista = arquivos();
  const exportadas = constantesExportadas(lista);
  const saida: string[] = [];
  for (const f of lista) {
    const s = fs.readFileSync(path.join(RAIZ, f), "utf8");
    const sessao = clientesDaSessao(s);
    const receptores = [...sessao].map((n) => n.replace(/[$]/g, "\\$"));
    if (/\(await createClient\(\)\)/.test(s)) receptores.push("\\(await createClient\\(\\)\\)");
    if (receptores.length === 0) continue;
    const linha = (i: number) => s.slice(0, i).split("\n").length;
    for (const r of receptores) {
      for (const m of s.matchAll(new RegExp(`(?<![\\w.$])${r}\\s*\\.from\\(\\s*["'](\\w+)["']\\s*\\)`, "g"))) {
        const tabela = m[1]!;
        const arg = argumentoDoSelect(s, m.index! + m[0].length);
        if (arg === null) continue;
        for (const colunas of resolver(arg, s, exportadas)) {
          if (tabela === "channel_sessions" && SEGREDO.test(colunas)) {
            saida.push(`${f}:${linha(m.index!)} select(${colunas.slice(0, 80)})`);
          }
          for (const e of colunas.matchAll(/(?:channel_sessions|channel_session_id)(?:!\w+)?\s*\(([^)]*)\)/g)) {
            if (SEGREDO.test(e[1]!)) saida.push(`${f}:${linha(m.index!)} embutido channel_sessions(${e[1]!.slice(0, 80)})`);
          }
        }
      }
    }
  }
  return saida;
}

describe("o cliente da sessão não lê segredo de channel_sessions (migration 9958)", () => {
  it("nenhum select da sessão pede o token, a URL registrada, coluna cifrada ou *", () => {
    expect(achados()).toEqual([]);
  });

  it("CONTROLE: a varredura reconhece o cliente da sessão e o padrão que ela recusa", () => {
    const amostra = `import { createClient } from "@/lib/supabase/server";
      const supabase = await createClient();
      const { data } = await supabase.from("channel_sessions").select("id, meta_token_encrypted").eq("id", x);`;
    expect([...clientesDaSessao(amostra)]).toEqual(["supabase"]);
    const i = amostra.indexOf(`.from("channel_sessions")`) + `.from("channel_sessions")`.length;
    const arg = argumentoDoSelect(amostra, i)!;
    expect(SEGREDO.test(resolver(arg, amostra, new Map()).join(","))).toBe(true);
    expect(SEGREDO.test("id, display_name, status, metadata")).toBe(false);
    expect(SEGREDO.test("*")).toBe(true);
  });
});
