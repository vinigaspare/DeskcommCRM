#!/usr/bin/env bash
# No single-server, o servidor do app fala com o login pela rede privada, e
# quem já instalou recebe isso pelo update.sh, sem editar nada.
#
#   bash tests/shell/single-server-url-interna-do-supabase.test.sh
#
# É a chave SUPABASE_SERVER_URL que liga a recusa do login por senha vindo de
# fora no Caddyfile.single-server (tests/shell/caddy-single-server-login-por-senha.test.sh).
# Aqui se prova quem a grava: `gravar_url_interna_do_supabase` (_common.sh), que
# `atualizar_supabase_single_server` chama ANTES de subir qualquer coisa, e o
# `install.sh`, que reescreve o .env. Fora do single-server nada muda.
#
# Nada aqui toca a máquina de quem roda: `docker` é um dublê que registra o que
# recebe.
set -uo pipefail
unset COMPOSE_PROJECT_NAME SINGLE_SERVER PSQL_DOCKER_NETWORK REVERSE_PROXY SUPABASE_SERVER_URL \
  SMTP_HOST RESEND_API_KEY

ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
KIT_DIR="$ROOT/hostgator-setup-kit"
WORK="$(cd "$(mktemp -d)" && pwd -P)"
trap 'rm -rf "$WORK"' EXIT

FAILS=0
check() {  # check <descrição> <comando...>
  if "${@:2}"; then printf '  ✓ %s\n' "$1"; else printf '  ✗ %s\n' "$1"; FAILS=$((FAILS + 1)); fi
}
igual() { [ "$1" = "$2" ] || { printf '    esperado [%s], veio [%s]\n' "$2" "$1"; return 1; }; }

mkdir -p "$WORK/bin"
cat > "$WORK/bin/docker" <<'STUB'
#!/usr/bin/env bash
printf '%s\n' "$*" >> "$DUBLE_LOG"
exit 0
STUB
chmod +x "$WORK/bin/docker"
export DUBLE_LOG="$WORK/docker.log"
PATH="$WORK/bin:$PATH"

# roda <projeto> <SINGLE_SERVER> <trecho de shell> → imprime o que o trecho imprimir
roda() {
  ( cd "$1" && export PROJECT_DIR="$1" SINGLE_SERVER="$2" KIT_DIR="$KIT_DIR" \
      && source "$KIT_DIR/_common.sh" && set +e && eval "$3" )
}

projeto() {  # projeto <dir>
  mkdir -p "$1/.runtime/supabase"
  printf '%s\n' 'DOMAIN=crm.exemplo.com.br' 'NEXT_PUBLIC_SUPABASE_URL=https://crm.exemplo.com.br' \
    'SUPABASE_SERVER_URL=' > "$1/.env"
  printf '%s\n' 'SITE_URL=https://crm.exemplo.com.br' > "$1/.runtime/supabase/.env"
  printf 'ref=%s\n' "$(sed -n 's/^SUPABASE_REF="\{0,1\}\([^"]*\)"\{0,1\}$/\1/p' "$KIT_DIR/_common.sh" | head -1)" \
    > "$1/.runtime/supabase/.supabase-version"
}

echo "a atualização de quem já instalou no single-server grava a chave antes de subir:"
P="$WORK/ss"; projeto "$P"; : > "$DUBLE_LOG"
SAIDA="$(roda "$P" 1 'atualizar_supabase_single_server >/dev/null 2>&1; echo "rc=$? amb=${SUPABASE_SERVER_URL:-}"')"
check "a chave está no .env, com o gateway da rede privada" \
  igual "$(grep '^SUPABASE_SERVER_URL=' "$P/.env")" "SUPABASE_SERVER_URL=http://supabase-envoy:8000"
check "uma linha só (a vazia de antes saiu)" igual "$(grep -c '^SUPABASE_SERVER_URL=' "$P/.env")" 1
check "e no ambiente, que o compose prefere ao .env" igual "${SAIDA#* }" "amb=http://supabase-envoy:8000"
check "o resto do .env ficou como estava" igual "$(grep -c '^DOMAIN=crm.exemplo.com.br$' "$P/.env")" 1

echo "um valor que o operador tinha posto é trocado pelo do kit (é do kit, como a rede):"
printf '%s\n' 'SUPABASE_SERVER_URL=https://crm.exemplo.com.br' >> "$P/.env"
roda "$P" 1 'gravar_url_interna_do_supabase "$PROJECT_DIR/.env"' >/dev/null 2>&1
check "volta ao gateway da rede privada" \
  igual "$(grep '^SUPABASE_SERVER_URL=' "$P/.env")" "SUPABASE_SERVER_URL=http://supabase-envoy:8000"

echo "fora do single-server, nada muda:"
C="$WORK/comum"; mkdir -p "$C"
printf '%s\n' 'SUPABASE_SERVER_URL=http://kong:8000' > "$C/.env"
roda "$C" 0 'gravar_url_interna_do_supabase "$PROJECT_DIR/.env"; echo "amb=${SUPABASE_SERVER_URL:-}"' > "$WORK/comum.txt" 2>&1
check "o valor do operador fica" igual "$(cat "$C/.env")" "SUPABASE_SERVER_URL=http://kong:8000"
check "e o ambiente não é tocado" igual "$(tail -1 "$WORK/comum.txt")" "amb="

echo "o instalador, que reescreve o .env, grava a do kit no single-server e preserva a do operador fora dele:"
check "o install.sh decide pela variável SINGLE_SERVER" \
  igual "$(grep -c 'envq SUPABASE_SERVER_URL "$URL_INTERNA_DO_SUPABASE"' "$KIT_DIR/install.sh")" 1
envq() { printf '%s=%s\n' "$1" "$2"; }
# shellcheck disable=SC2034  # lida pelo trecho do install.sh avaliado abaixo
URL_INTERNA_DO_SUPABASE="http://supabase-envoy:8000"
TRECHO="$(sed -n '/  if \[ "${SINGLE_SERVER:-0}" = "1" \]; then$/,/^  fi$/p' "$KIT_DIR/install.sh" \
  | awk '/envq SUPABASE_SERVER_URL/{achou=1} {buf=buf $0 "\n"} /^  fi$/{ if (achou) { printf "%s", buf; exit } buf=""; achou=0 }')"
check "o trecho do install.sh foi achado" igual "$([ -n "$TRECHO" ] && echo sim)" sim
check "single-server: a do kit" igual "$(SINGLE_SERVER=1 SUPABASE_SERVER_URL= eval "$TRECHO")" "SUPABASE_SERVER_URL=http://supabase-envoy:8000"
check "comum: a do operador" igual "$(SINGLE_SERVER=0 SUPABASE_SERVER_URL=http://kong:8000 eval "$TRECHO")" "SUPABASE_SERVER_URL=http://kong:8000"
check "comum sem nada: vazia, como sempre" igual "$(SINGLE_SERVER=0 SUPABASE_SERVER_URL= eval "$TRECHO")" "SUPABASE_SERVER_URL="

[ "$FAILS" -eq 0 ] || { echo "✖ $FAILS falha(s)" >&2; exit 1; }
echo "ok: no single-server o servidor do app fala com o login pela rede privada, inclusive em quem já instalou"
