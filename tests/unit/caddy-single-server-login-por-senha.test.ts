/**
 * No single-server, o login por senha só entra pelo servidor do app.
 *
 * A tela de login não chama o serviço de login direto: quem troca e-mail e
 * senha por sessão é a server action (`app/actions/auth/signInWithPassword.ts`),
 * que conta as tentativas antes de perguntar. O Caddyfile.single-server
 * publicava `/auth/v1/*` inteiro, e o pedido de senha feito direto ao serviço
 * de login passava por cima dessa conta. A recusa está no Caddy; ela só pode
 * ligar quando o servidor do app já não passa por ele, e por isso as duas
 * peças leem a MESMA chave do .env (SUPABASE_SERVER_URL).
 *
 * Este teste lê os arquivos (roda no CI sem Caddy). O que o Caddy FAZ com a
 * regra, inclusive com os jeitos de esconder o grant_type, está em
 * tests/shell/caddy-single-server-login-por-senha.test.sh, que roda o Caddy de
 * verdade quando ele existe na máquina.
 */
import { readFileSync } from "node:fs";
import path from "node:path";

import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/logger", () => ({ logger: { warn: vi.fn(), info: vi.fn(), error: vi.fn() } }));

import { urlDoSupabaseNoServidor } from "@/lib/supabase/url-do-servidor";

const RAIZ = path.resolve(__dirname, "../..");
const ler = (rel: string) => readFileSync(path.join(RAIZ, rel), "utf8");

const CADDY = ler("Caddyfile.single-server");
const COMPOSE_SS = ler("docker-compose.single-server.yml");
const OVERRIDE_SB = ler("hostgator-setup-kit/supabase-single-server.override.yml");
const COMMON = ler("hostgator-setup-kit/_common.sh");
const INSTALL_SS = ler("hostgator-setup-kit/install-single-server.sh");
const INSTALL = ler("hostgator-setup-kit/install.sh");
const UPDATE = ler("hostgator-setup-kit/update.sh");

function blocoDoMatcher(): string {
  const m = CADDY.match(/@token_por_senha \{([\s\S]*?)\n\t\t\}/);
  if (!m?.[1]) throw new Error("o matcher @token_por_senha sumiu do Caddyfile.single-server");
  return m[1];
}

function corpoDaFuncao(fonte: string, nome: string): string {
  const i = fonte.indexOf(`${nome}() {`);
  if (i < 0) throw new Error(`função ${nome} não achada`);
  return fonte.slice(i, fonte.indexOf("\n}\n", i));
}

describe("Caddyfile.single-server recusa o login por senha vindo de fora", () => {
  it("o matcher pega POST /auth/v1/token, ligado só com SUPABASE_SERVER_URL http(s)", () => {
    const m = blocoDoMatcher();
    expect(m).toMatch(/^\s*method POST$/m);
    expect(m).toMatch(/^\s*path \/auth\/v1\/token \/auth\/v1\/token\/\*$/m);
    expect(m).toContain('{env.SUPABASE_SERVER_URL}.matches("(?i)^[[:space:]]*https?://")');
  });

  it("passa só um grant_type conhecido, que não é o de senha, com corpo JSON", () => {
    const m = blocoDoMatcher();
    const lista = m.match(/grant_type\}\.matches\("\^\(([^)]*)\)\$"\)/)?.[1]?.split("|") ?? [];
    expect(lista.length).toBeGreaterThan(0);
    expect(lista).toContain("refresh_token");
    expect(lista).toContain("pkce");
    expect(lista).not.toContain("password");
    expect(m).toContain('{http.request.header.Content-Type}.matches("(?i)^application/json")');
  });

  it("a recusa vem ANTES de mandar /auth/v1* para o Supabase", () => {
    const recusa = CADDY.indexOf("respond @token_por_senha 403");
    const supabase = CADDY.indexOf("reverse_proxy @supabase");
    expect(recusa).toBeGreaterThan(0);
    expect(recusa).toBeLessThan(supabase);
    // `route` mantém a ordem escrita; fora dele o Caddy reordenaria as diretivas.
    expect(CADDY.lastIndexOf("route {", recusa)).toBeGreaterThan(0);
  });

  it("o Caddy recebe a MESMA chave que o app lê pelo env_file", () => {
    const caddy = COMPOSE_SS.slice(COMPOSE_SS.indexOf("\n  caddy:"));
    expect(caddy).toMatch(/environment:\n\s+SUPABASE_SERVER_URL: \$\{SUPABASE_SERVER_URL:-\}/);
  });

  it("o critério do Caddy é o do app: o que o app aceita, o Caddy aceita, e vice-versa", () => {
    // `[[:space:]]` do RE2 escrito em JS.
    const doCaddy = /^\s*https?:\/\//i;
    for (const v of ["http://supabase-envoy:8000", " HTTPS://x", "https://x/", "x", "", "ftp://x", "supabase-envoy:8000"]) {
      const appUsaInterna = urlDoSupabaseNoServidor(v, "https://publica") !== "https://publica";
      expect(doCaddy.test(v), v).toBe(appUsaInterna);
    }
  });
});

describe("o servidor do app fala com o login pela rede privada no single-server", () => {
  const URL_INTERNA = COMMON.match(/^URL_INTERNA_DO_SUPABASE="(http:\/\/([^:"]+):(\d+))"$/m);

  it("o endereço do kit é o apelido do gateway na rede privada, na porta do contêiner", () => {
    expect(URL_INTERNA).not.toBeNull();
    const [, , host, porta] = URL_INTERNA!;
    expect(OVERRIDE_SB).toMatch(new RegExp(`deskcomm_private:\\n\\s+aliases: \\[${host}\\]`));
    expect(OVERRIDE_SB).toMatch(new RegExp(`:\\$\\{API_GW_HTTP_PORT:-8000\\}:${porta}"`));
    // o mesmo destino que o Caddyfile usa para as APIs do Supabase
    expect(CADDY).toContain(`reverse_proxy @supabase ${host}:${porta}`);
  });

  it("app e worker estão na rede privada onde o gateway tem esse apelido", () => {
    for (const servico of ["app", "worker"]) {
      const cabeca = `\n  ${servico}:\n`;
      const trecho = COMPOSE_SS.slice(COMPOSE_SS.indexOf(cabeca) + cabeca.length).split(/\n  [a-z-]+:\n/)[0];
      expect(trecho, servico).toContain("- supabase_private");
    }
    expect(COMPOSE_SS).toMatch(/supabase_private:\n\s+external: true\n\s+name: \$\{SINGLE_SERVER_NETWORK:-deskcomm_single_server\}/);
    expect(OVERRIDE_SB).toMatch(/deskcomm_private:\n\s+external: true\n\s+name: \$\{SINGLE_SERVER_NETWORK:-deskcomm_single_server\}/);
  });

  it("a instalação grava a chave", () => {
    expect(INSTALL_SS).toMatch(/^SINGLE_SERVER=1 gravar_url_interna_do_supabase "\$app_env"$/m);
    expect(INSTALL).toContain('envq SUPABASE_SERVER_URL "$URL_INTERNA_DO_SUPABASE"');
  });

  it("quem já instalou recebe a chave ANTES do up -d que recria app e Caddy", () => {
    // Na atualização que traz o conserto quem roda é o update.sh ANTIGO, que
    // relê o _common.sh depois do checkout e chama esta função: o corpo novo
    // dela é o que roda, e tem de gravar antes de qualquer saída por erro.
    const corpo = corpoDaFuncao(COMMON, "atualizar_supabase_single_server");
    const grava = corpo.indexOf('gravar_url_interna_do_supabase "${PROJECT_DIR:-$PWD}/.env"');
    expect(grava).toBeGreaterThan(0);
    expect(grava).toBeLessThan(corpo.indexOf("dc_supabase up -d --wait"));

    const chama = UPDATE.indexOf("atualizar_supabase_single_server ||");
    expect(chama).toBeGreaterThan(UPDATE.indexOf('git checkout --quiet "$TARGET_TAG"'));
    expect(chama).toBeLessThan(UPDATE.indexOf("if ! subir_o_parque; then"));
    expect(chama).toBeLessThan(UPDATE.indexOf("  recriar_o_proxy || true"));
  });

  it("a gravação exporta, porque o compose prefere o ambiente ao .env", () => {
    const corpo = corpoDaFuncao(COMMON, "gravar_url_interna_do_supabase");
    expect(corpo).toContain('[ "${SINGLE_SERVER:-0}" = "1" ] || return 0');
    expect(corpo).toContain('set_env_var "$1" SUPABASE_SERVER_URL "$URL_INTERNA_DO_SUPABASE"');
    expect(corpo).toContain('export SUPABASE_SERVER_URL="$URL_INTERNA_DO_SUPABASE"');
  });
});
