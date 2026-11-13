/**
 * O KIT NUNCA LIGA A AUTOCONFIRMAÇÃO DE E-MAIL DO SUPABASE.
 *
 * Com `ENABLE_EMAIL_AUTOCONFIRM` (no `.env` do Supabase self-hosted, que o
 * compose dele mapeia para `GOTRUE_MAILER_AUTOCONFIRM`) ligado, o serviço de
 * login dá a conta por confirmada sem que ninguém prove ser dono do e-mail.
 * Somado a um provedor externo ligado à mão (Google), isso abre a porta para
 * uma conta se passar por outra pelo endereço. O padrão do produto já desarma:
 * o instalador single-server grava `false` explícito, para que um bump do
 * Supabase não troque o valor calado (decisão do dono em 13/11/2026).
 *
 * Esta cerca reprova:
 * 1. o instalador single-server que deixar de gravar `false` literal;
 * 2. qualquer arquivo executável do kit, e qualquer compose da raiz que o kit
 *    usa, que dê às variáveis um valor verdadeiro, um valor que não é literal
 *    (o kit não pode decidir isto por variável de fora) ou um padrão
 *    verdadeiro em `${...:-true}`.
 *
 * O que ela NÃO mede: uma instalação existente onde o operador ligou a
 * variável à mão no `.env` do Supabase. O `update.sh` não reescreve esse valor.
 */
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";

import { describe, expect, it } from "vitest";

const RAIZ = join(__dirname, "..", "..");
const KIT = join(RAIZ, "hostgator-setup-kit");
const INSTALADOR = join(KIT, "install-single-server.sh");

const NOMES = ["ENABLE_EMAIL_AUTOCONFIRM", "GOTRUE_MAILER_AUTOCONFIRM"] as const;
// Arquivo que roda ou que o Docker lê. Documentação (.md, .html) fica de fora:
// ela pode citar o nome para dizer que não se liga.
const EXECUTAVEL = /(\.sh|\.ya?ml|\.conf|\.env[^/]*)$|^[^.]+$/;

function arquivosDoKit(dir: string): string[] {
  const saida: string[] = [];
  for (const nome of readdirSync(dir)) {
    const caminho = join(dir, nome);
    if (statSync(caminho).isDirectory()) saida.push(...arquivosDoKit(caminho));
    else if (EXECUTAVEL.test(nome)) saida.push(caminho);
  }
  return saida;
}

/** Os compose da raiz que algum arquivo do kit cita pelo nome: é o que vai para a VPS. */
function composeDoKit(arquivosKit: string[]): string[] {
  const textoDoKit = arquivosKit.map((f) => readFileSync(f, "utf8")).join("\n");
  return readdirSync(RAIZ)
    .filter((nome) => /^docker-compose.*\.ya?ml$/.test(nome) && textoDoKit.includes(nome))
    .map((nome) => join(RAIZ, nome));
}

const FALSO = /^(false|0|f)$/i;

/**
 * Lê o valor que a linha dá a uma das variáveis, nas formas que o kit usa:
 * `set_env_var <arquivo> NOME valor`, `NOME=valor`, `NOME: valor` e
 * `- NOME=valor`. Devolve `null` quando a linha só cita o nome.
 */
function valorAtribuido(linha: string, nome: string): string | null {
  const formas = [
    new RegExp(`\\bset_env_var\\s+\\S+\\s+${nome}\\s+(\\S+)`),
    // O nome DENTRO de `${...}` é o repasse, não a atribuição.
    new RegExp(`(?<!\\$\\{)\\b${nome}\\s*[=:]\\s*(\\S+)`),
  ];
  for (const forma of formas) {
    const m = linha.match(forma);
    if (m?.[1] !== undefined) return m[1].replace(/^["']|["']$/g, "");
  }
  return null;
}

/** `null` quando a linha é aceitável; senão, o motivo. */
function violacao(linha: string): string | null {
  const util = linha.replace(/^\s*#.*$/, "");
  for (const nome of NOMES) {
    if (!util.includes(nome)) continue;
    const valor = valorAtribuido(util, nome);
    if (valor === null) continue;
    if (FALSO.test(valor)) continue;
    // Repasse de uma para a outra (o compose do Supabase faz
    // `GOTRUE_MAILER_AUTOCONFIRM: ${ENABLE_EMAIL_AUTOCONFIRM}`) é aceito, desde
    // que o padrão, quando houver, seja falso.
    const repasse = valor.match(/^\$\{(ENABLE_EMAIL_AUTOCONFIRM|GOTRUE_MAILER_AUTOCONFIRM)(?::?-([^}]*))?\}$/);
    if (repasse && (repasse[2] === undefined || FALSO.test(repasse[2]))) continue;
    return `${nome} recebe "${valor}"`;
  }
  return null;
}

describe("o kit não liga a autoconfirmação de e-mail", () => {
  it("o instalador single-server grava `false` literal no .env do Supabase", () => {
    const texto = readFileSync(INSTALADOR, "utf8");
    const gravacoes = texto
      .split("\n")
      .filter((l) => !/^\s*#/.test(l) && /\bset_env_var\b.*\bENABLE_EMAIL_AUTOCONFIRM\b/.test(l));
    expect(gravacoes).toEqual(['set_env_var "$supabase_env" ENABLE_EMAIL_AUTOCONFIRM false']);
  });

  it("nenhum arquivo do kit nem compose que ele usa dá valor verdadeiro às variáveis", () => {
    const kit = arquivosDoKit(KIT);
    const alvos = [...kit, ...composeDoKit(kit)];
    // Controle de alcance: a varredura enxerga o instalador e o compose de
    // produção. Sem isto, uma lista vazia passaria por "nenhuma violação".
    expect(alvos).toContain(INSTALADOR);
    expect(alvos).toContain(join(RAIZ, "docker-compose.prod.yml"));

    const achados: string[] = [];
    for (const arquivo of alvos) {
      if (!existsSync(arquivo)) continue;
      readFileSync(arquivo, "utf8")
        .split("\n")
        .forEach((linha, i) => {
          const motivo = violacao(linha);
          if (motivo) achados.push(`${relative(RAIZ, arquivo)}:${i + 1}: ${motivo}`);
        });
    }
    expect(achados).toEqual([]);
  });

  it("controle: a regra reprova as formas de ligar e aceita as de manter desligado", () => {
    const ligam = [
      'set_env_var "$supabase_env" ENABLE_EMAIL_AUTOCONFIRM true',
      'set_env_var "$supabase_env" ENABLE_EMAIL_AUTOCONFIRM "$AUTOCONFIRM"',
      "ENABLE_EMAIL_AUTOCONFIRM=true",
      "ENABLE_EMAIL_AUTOCONFIRM=1",
      '      GOTRUE_MAILER_AUTOCONFIRM: "true"',
      "      GOTRUE_MAILER_AUTOCONFIRM: ${ENABLE_EMAIL_AUTOCONFIRM:-true}",
      "      - GOTRUE_MAILER_AUTOCONFIRM=TRUE",
    ];
    for (const linha of ligam) expect(violacao(linha), linha).not.toBeNull();

    const mantem = [
      'set_env_var "$supabase_env" ENABLE_EMAIL_AUTOCONFIRM false',
      "ENABLE_EMAIL_AUTOCONFIRM=false",
      "      GOTRUE_MAILER_AUTOCONFIRM: ${ENABLE_EMAIL_AUTOCONFIRM}",
      "      GOTRUE_MAILER_AUTOCONFIRM: ${ENABLE_EMAIL_AUTOCONFIRM:-false}",
      "# ENABLE_EMAIL_AUTOCONFIRM=true fica só no comentário",
      'grep -q "ENABLE_EMAIL_AUTOCONFIRM" "$arquivo"',
    ];
    for (const linha of mantem) expect(violacao(linha), linha).toBeNull();
  });
});
