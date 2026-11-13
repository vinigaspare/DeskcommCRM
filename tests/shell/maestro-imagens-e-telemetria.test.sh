#!/usr/bin/env bash
# A instalação pelo script Maestro sobe SÓ as imagens do fork, fixadas, e nasce
# com a telemetria desligada.
#
#   bash tests/shell/maestro-imagens-e-telemetria.test.sh
#
# - Sem APP_IMAGE, WORKER_IMAGE ou SCHEDULER_IMAGE o subir.sh recusa, em vez de
#   cair nas imagens do upstream; imagem do upstream e tag móvel também recusam.
#   Tag <sha>, digest e ID de imagem carregada por artefato passam.
# - VOICE_AGENT_IMAGE, quando vem, segue a mesma regra e vai para o .env.
# - Sem escolha, o .env sai com SENTRY_DSN='off'; uma escolha já feita (no
#   .env anterior ou no .env.maestro, inclusive vazia) é preservada.
#
# Nada aqui toca a máquina de quem roda: o script roda numa cópia da árvore,
# com `docker`, `curl` e `crontab` dublês que só registram o que recebem.
set -uo pipefail

ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT

FAILS=0
check() {  # check <descrição> <comando...>
  if "${@:2}"; then printf '  ✓ %s\n' "$1"; else printf '  ✗ %s\n' "$1"; FAILS=$((FAILS + 1)); fi
}
igual() { [ "$1" = "$2" ] || { printf '    esperado [%s], veio [%s]\n' "$2" "$1"; return 1; }; }
diferente() { [ "$1" != "$2" ] || { printf '    não esperava [%s]\n' "$1"; return 1; }; }
contem() { grep -qF -- "$2" "$1" || { printf '    [%s] não está em %s\n' "$2" "$1"; return 1; }; }
nao_contem() { ! grep -qF -- "$2" "$1" || { printf '    [%s] apareceu em %s\n' "$2" "$1"; return 1; }; }

mkdir -p "$WORK/bin"
cat > "$WORK/bin/docker" <<'STUB'
#!/usr/bin/env bash
printf '%s\n' "$*" >> "$DUBLE_LOG"
case " $* " in
  *" compose "*" ps -q "*) printf 'c0ffee\n'; exit 0 ;;
  *" inspect "*) printf 'healthy\n'; exit 0 ;;
  *"table_name='organizations'"*) printf '1\n'; exit 0 ;;
  *"count(*) from information_schema.tables"*) printf '200\n'; exit 0 ;;
esac
case " $* " in *" -i "*) cat > /dev/null ;; esac
exit 0
STUB
printf '#!/usr/bin/env bash\nexit 0\n' > "$WORK/bin/curl"
printf '#!/usr/bin/env bash\n[ "${1:-}" = -l ] && exit 0\ncat > /dev/null\n' > "$WORK/bin/crontab"
chmod +x "$WORK/bin/"*
export PATH="$WORK/bin:$PATH"

NS="ghcr.io/vinigaspare"
# O namespace do upstream sai do kit, nunca escrito à mão (cerca
# tests/unit/namespace-das-imagens.test.ts).
UPSTREAM="$(sed -n 's/^IMG_NS="\(.*\)"$/\1/p' "$ROOT/hostgator-setup-kit/_common.sh" | head -1)"
[ -n "$UPSTREAM" ] || { echo "não consegui ler IMG_NS de _common.sh"; exit 1; }
DIGEST="sha256:$(printf 'a%.0s' $(seq 1 64))"

arvore() {  # arvore <dir> [linhas extras do .env.maestro...]
  local d="$1"; shift
  mkdir -p "$d/supabase"
  cp -R "$ROOT/maestro" "$ROOT/hostgator-setup-kit" "$d/"
  : > "$d/docker-compose.prod.yml"
  : > "$d/docker.log"
  printf '%s\n' '-- baseline de mentira' > "$d/supabase/baseline.sql"
  printf '%s\n' 'SUPABASE_SERVICE_ROLE_KEY=chave-de-servico-de-mentira' \
    'SUPABASE_DB_URL=postgresql://postgres:***@db.projeto.supabase.co:5432/postgres' > "$d/.env.segredos"
  printf '%s\n' "DOMAIN='crm.exemplo.com'" "NEXT_PUBLIC_SUPABASE_URL='https://projeto.supabase.co'" \
    "NEXT_PUBLIC_SUPABASE_ANON_KEY='anon-de-mentira'" "OWNER_EMAIL='dono@exemplo.com'" "$@" > "$d/.env.maestro"
}

PINOS=("APP_IMAGE='$NS/nautilus-app:abc1234'" "WORKER_IMAGE='$NS/nautilus-worker:abc1234'"
  "SCHEDULER_IMAGE='$NS/nautilus-scheduler:abc1234'")

subir() {  # subir <dir> <saída> → rc
  local rc=0
  ( cd "$1" && DUBLE_LOG="$1/docker.log" bash maestro/subir.sh ) > "$2" 2>&1 < /dev/null || rc=$?
  printf '%s' "$rc"
}

echo "sem pino de imagem: recusa antes de escrever o .env e de subir:"
A="$WORK/a"; arvore "$A"
RC="$(subir "$A" "$WORK/a.txt")"
check "o script para" diferente "$RC" 0
check "diz qual variável falta" contem "$WORK/a.txt" "falta APP_IMAGE"
check "não escreveu .env" test ! -f "$A/.env"
check "não chamou o docker compose" nao_contem "$A/docker.log" "compose"

echo "imagem do upstream: recusa:"
B="$WORK/b"; arvore "$B" "APP_IMAGE='$UPSTREAM/deskcommcrm:stable'" "${PINOS[@]:1}"
RC="$(subir "$B" "$WORK/b.txt")"
check "o script para" diferente "$RC" 0
check "diz que não é imagem do fork" contem "$WORK/b.txt" "não é imagem do fork"
check "não escreveu .env" test ! -f "$B/.env"

echo "tag móvel do fork sem digest: recusa:"
C="$WORK/c"; arvore "$C" "${PINOS[0]}" "WORKER_IMAGE='$NS/nautilus-worker:latest'" "${PINOS[2]}"
RC="$(subir "$C" "$WORK/c.txt")"
check "o script para" diferente "$RC" 0
check "diz que a tag é móvel" contem "$WORK/c.txt" "tag móvel :latest"

echo "imagem de outro nome no mesmo registro: recusa:"
D="$WORK/d"; arvore "$D" "APP_IMAGE='$NS/nautilus-app-outra:abc1234'" "${PINOS[@]:1}"
RC="$(subir "$D" "$WORK/d.txt")"
check "o script para" diferente "$RC" 0

echo "pinos do fork (sha, digest, ID local) e sem escolha de telemetria: sobe com SENTRY_DSN='off':"
E="$WORK/e"; arvore "$E" "APP_IMAGE='$NS/nautilus-app:abc1234@$DIGEST'" "WORKER_IMAGE='$NS/nautilus-worker@$DIGEST'" \
  "SCHEDULER_IMAGE='$DIGEST'" "VOICE_AGENT_IMAGE='$NS/nautilus-voice-agent:abc1234'"
RC="$(subir "$E" "$WORK/e.txt")"
check "o script chegou ao fim" igual "$RC" 0
check "o .env leva o app com digest" contem "$E/.env" "APP_IMAGE='$NS/nautilus-app:abc1234@$DIGEST'"
check "o .env leva o scheduler pelo ID local" contem "$E/.env" "SCHEDULER_IMAGE='$DIGEST'"
check "o .env leva a imagem do agente de voz" contem "$E/.env" "VOICE_AGENT_IMAGE='$NS/nautilus-voice-agent:abc1234'"
check "o .env nasce com a telemetria desligada" contem "$E/.env" "SENTRY_DSN='off'"
check "nenhuma imagem do upstream no .env" nao_contem "$E/.env" "$UPSTREAM"

echo "agente de voz do upstream: recusa:"
F="$WORK/f"; arvore "$F" "${PINOS[@]}" "VOICE_AGENT_IMAGE='$UPSTREAM/deskcomm-voice-agent:stable'"
RC="$(subir "$F" "$WORK/f.txt")"
check "o script para" diferente "$RC" 0

echo "escolha de telemetria já feita: é preservada:"
G="$WORK/g"; arvore "$G" "${PINOS[@]}" "SENTRY_DSN='https://chave@sentry.nautilus.exemplo/1'"
RC="$(subir "$G" "$WORK/g.txt")"
check "o script chegou ao fim" igual "$RC" 0
check "o DSN próprio vai para o .env" contem "$G/.env" "SENTRY_DSN='https://chave@sentry.nautilus.exemplo/1'"
sed -i.bak "/^SENTRY_DSN=/d" "$G/.env.maestro"
RC="$(subir "$G" "$WORK/g2.txt")"
check "rodando de novo sem a linha no .env.maestro, o .env anterior segura o DSN" \
  contem "$G/.env" "SENTRY_DSN='https://chave@sentry.nautilus.exemplo/1'"
H="$WORK/h"; arvore "$H" "${PINOS[@]}" "SENTRY_DSN=''"
RC="$(subir "$H" "$WORK/h.txt")"
check "vazio escolhido de propósito fica vazio" contem "$H/.env" "SENTRY_DSN=''"

[ "$FAILS" -eq 0 ] || { echo "✖ $FAILS falha(s)" >&2; exit 1; }
echo "ok: o Maestro sobe só as imagens fixadas do fork e nasce sem telemetria"
