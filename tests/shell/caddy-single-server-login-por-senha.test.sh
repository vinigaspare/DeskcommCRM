#!/usr/bin/env bash
# No single-server, o Caddy recusa o login por senha que chega de fora.
#
#   bash tests/shell/caddy-single-server-login-por-senha.test.sh
#
# Roda o Caddyfile.single-server DE VERDADE (o bloco `route` inteiro, sem
# reescrever regra nenhuma), num Caddy local, com o Envoy do Supabase e o app
# trocados por dois respondedores locais. Tudo por socket unix: nenhuma porta
# da máquina é aberta, e nada sai dela. A regra lida a seco (sem Caddy) está em
# tests/unit/caddy-single-server-login-por-senha.test.ts; aqui se prova o que o
# Caddy FAZ com ela, inclusive com os jeitos de esconder o grant_type=password.
#
# Sem `caddy` no PATH (o CI de shell não o instala), o teste avisa e sai 0.
set -uo pipefail

ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
command -v caddy >/dev/null 2>&1 || { echo "pulado: caddy não está instalado nesta máquina"; exit 0; }
command -v curl >/dev/null 2>&1 || { echo "pulado: curl não está instalado nesta máquina"; exit 0; }

# Socket unix tem limite de ~100 caracteres de caminho: /tmp curto, não o TMPDIR.
WORK="$(mktemp -d /tmp/caddy-ss.XXXXXX)"
PID=""
parar() { [ -n "$PID" ] && kill "$PID" 2>/dev/null; wait "$PID" 2>/dev/null; PID=""; }
trap 'parar; rm -rf "$WORK"' EXIT

FAILS=0
check() {  # check <descrição> <esperado> <obtido>
  if [ "$2" = "$3" ]; then printf '  ✓ %s\n' "$1"
  else printf '  ✗ %s (esperado [%s], veio [%s])\n' "$1" "$2" "$3"; FAILS=$((FAILS + 1)); fi
}

# O arquivo de verdade, com três trocas que não tocam nas regras: o bloco
# global (sem ACME, sem admin, tudo em socket), os dois destinos e o import.
mkdir -p "$WORK/sites"
sed -e "s|email {\$ACME_EMAIL}|admin off\\
	auto_https off\\
	default_bind unix/$WORK/borda.sock|" \
    -e "s|supabase-envoy:8000|unix/$WORK/supabase.sock|" \
    -e "s|reverse_proxy app:3000|reverse_proxy unix/$WORK/app.sock|" \
    -e "s|/etc/caddy/sites/\\*.caddy|$WORK/sites/*.caddy|" \
    "$ROOT/Caddyfile.single-server" > "$WORK/Caddyfile"
cat >> "$WORK/Caddyfile" <<EOF

http:// {
	bind unix/$WORK/supabase.sock
	respond "supabase {method} {uri}"
}
http:// {
	bind unix/$WORK/app.sock
	respond "app {method} {uri}"
}
EOF
grep -q 'unix/.*supabase.sock' "$WORK/Caddyfile" && grep -q 'unix/.*app.sock' "$WORK/Caddyfile" \
  || { echo "✖ as trocas do teste não pegaram no Caddyfile.single-server (o arquivo mudou de forma?)" >&2; exit 1; }

subir() {  # subir <SUPABASE_SERVER_URL>
  parar
  rm -f "$WORK"/*.sock
  DOMAIN="http://crm.teste" SUPABASE_SERVER_URL="$1" \
    caddy run --config "$WORK/Caddyfile" --adapter caddyfile > "$WORK/caddy.log" 2>&1 &
  PID=$!
  local i
  for i in 1 2 3 4 5 6 7 8 9 10 11 12 13 14 15 16 17 18 19 20; do
    [ -S "$WORK/borda.sock" ] && [ -S "$WORK/supabase.sock" ] && return 0
    sleep 0.25
  done
  echo "✖ o Caddy não subiu:" >&2; tail -5 "$WORK/caddy.log" >&2; exit 1
}

J='Content-Type: application/json;charset=UTF-8'
# pede <método> <caminho> [curl args...] → "<código> <quem respondeu>"
pede() {
  local metodo="$1" caminho="$2" corpo; shift 2
  corpo="$(curl -s --path-as-is --unix-socket "$WORK/borda.sock" -X "$metodo" -o - -w ' %{http_code}' \
    "http://crm.teste$caminho" "$@")"
  printf '%s %s' "${corpo##* }" "$(printf '%s' "${corpo% *}" | awk '{print $1}')"
}

echo "com o servidor do app na rede privada (SUPABASE_SERVER_URL preenchida):"
subir "http://supabase-envoy:8000"
check "senha vinda de fora: recusada" "403 " "$(pede POST '/auth/v1/token?grant_type=password' -H "$J" -d '{}')"
check "renovar a sessão passa" "200 supabase" "$(pede POST '/auth/v1/token?grant_type=refresh_token' -H "$J" -d '{}')"
check "entrar com Google (pkce) passa" "200 supabase" "$(pede POST '/auth/v1/token?grant_type=pkce' -H "$J" -d '{}')"
check "id_token passa" "200 supabase" "$(pede POST '/auth/v1/token?grant_type=id_token' -H "$J" -d '{}')"
check "grant_type repetido, senha primeiro: recusado" "403 " \
  "$(pede POST '/auth/v1/token?grant_type=password&grant_type=refresh_token' -H "$J" -d '{}')"
check "grant_type repetido, senha depois: recusado" "403 " \
  "$(pede POST '/auth/v1/token?grant_type=refresh_token&grant_type=password' -H "$J" -d '{}')"
check "senha escrita com escape: recusada" "403 " "$(pede POST '/auth/v1/token?grant_type=pass%77ord' -H "$J" -d '{}')"
check "senha com escape quebrado ao lado: recusada" "403 " \
  "$(pede POST '/auth/v1/token?x=%zz&grant_type=password' -H "$J" -d '{}')"
check "sem grant_type: recusado" "403 " "$(pede POST '/auth/v1/token' -H "$J" -d '{}')"
check "grant_type no corpo de formulário: recusado" "403 " \
  "$(pede POST '/auth/v1/token?grant_type=refresh_token' -H 'Content-Type: application/x-www-form-urlencoded' -d 'grant_type=password')"
check "formulário e JSON juntos: recusado" "403 " \
  "$(pede POST '/auth/v1/token?grant_type=refresh_token' -H 'Content-Type: application/x-www-form-urlencoded' -H "$J" -d 'grant_type=password')"
check "barra dobrada no caminho: recusado" "403 " "$(pede POST '/auth/v1//token?grant_type=password' -H "$J" -d '{}')"
check "caminho com ponto: recusado" "403 " "$(pede POST '/auth/v1/./token?grant_type=password' -H "$J" -d '{}')"
check "maiúsculas no caminho: recusado" "403 " "$(pede POST '/AUTH/V1/TOKEN?grant_type=password' -H "$J" -d '{}')"
check "letra escapada no caminho: recusado" "403 " "$(pede POST '/auth/v1/%74oken?grant_type=password' -H "$J" -d '{}')"
check "barra no fim: recusado" "403 " "$(pede POST '/auth/v1/token/?grant_type=password' -H "$J" -d '{}')"
check "pré-voo do navegador (OPTIONS) passa" "200 supabase" "$(pede OPTIONS '/auth/v1/token?grant_type=refresh_token')"
check "código por e-mail passa" "200 supabase" "$(pede POST '/auth/v1/otp' -H "$J" -d '{}')"
check "confirmar link passa" "200 supabase" "$(pede POST '/auth/v1/verify' -H "$J" -d '{}')"
check "verificação em duas etapas passa" "200 supabase" "$(pede POST '/auth/v1/factors/x/verify' -H "$J" -d '{}')"
check "configurações do login passam" "200 supabase" "$(pede GET '/auth/v1/settings')"
check "REST segue no Supabase" "200 supabase" "$(pede GET '/rest/v1/contacts')"
check "o resto segue no app" "200 app" "$(pede GET '/app')"
check "o webhook global do WAHA segue fechado" "403 " "$(pede POST '/api/v1/webhooks/waha' -d '{}')"

echo "instalação que ainda não passou pelo kit novo (SUPABASE_SERVER_URL vazia):"
subir ""
check "a senha segue passando (o servidor ainda vai pelo Caddy)" "200 supabase" \
  "$(pede POST '/auth/v1/token?grant_type=password' -H "$J" -d '{}')"

echo "SUPABASE_SERVER_URL que o app recusaria (sem http://):"
subir "supabase-envoy:8000"
check "a senha segue passando, como o app, que cai na URL pública" "200 supabase" \
  "$(pede POST '/auth/v1/token?grant_type=password' -H "$J" -d '{}')"

[ "$FAILS" -eq 0 ] || { echo "✖ $FAILS falha(s)" >&2; exit 1; }
echo "ok: o Caddy do single-server recusa o login por senha vindo de fora, e só quando o app já não depende dele"
