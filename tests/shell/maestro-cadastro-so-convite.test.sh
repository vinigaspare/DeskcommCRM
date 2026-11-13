#!/usr/bin/env bash
# A instalação pelo script Maestro nasce com cadastro só por convite.
#
#   bash tests/shell/maestro-cadastro-so-convite.test.sh
#
# Decisão do dono do produto: a instalação Maestro é privada, empresas nascem
# pela agência ou por convite. O subir.sh grava SIGNUP_MODE=so_convite no .env
# e semeia a linha de platform_settings, sem sobrescrever escolha já feita: a
# variável que já existe (no .env anterior ou no .env.maestro) vence o padrão,
# e a linha que já existe no banco não é tocada (`on conflict do nothing`).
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
# psql com stdin (o bloco do dono): consome para o heredoc não quebrar.
case " $* " in *" -i "*) cat > /dev/null ;; esac
exit 0
STUB
printf '#!/usr/bin/env bash\nexit 0\n' > "$WORK/bin/curl"
printf '#!/usr/bin/env bash\n[ "${1:-}" = -l ] && exit 0\ncat > /dev/null\n' > "$WORK/bin/crontab"
chmod +x "$WORK/bin/"*
export PATH="$WORK/bin:$PATH"

arvore() {  # arvore <dir>: a cópia mínima que o subir.sh lê
  mkdir -p "$1/supabase"
  cp -R "$ROOT/maestro" "$ROOT/hostgator-setup-kit" "$1/"
  : > "$1/docker-compose.prod.yml"
  printf '%s\n' '-- baseline de mentira' > "$1/supabase/baseline.sql"
  printf '%s\n' 'SUPABASE_SERVICE_ROLE_KEY=chave-de-servico-de-mentira' \
    'SUPABASE_DB_URL=postgresql://postgres:***@db.projeto.supabase.co:5432/postgres' > "$1/.env.segredos"
  printf '%s\n' "DOMAIN='crm.exemplo.com'" "NEXT_PUBLIC_SUPABASE_URL='https://projeto.supabase.co'" \
    "NEXT_PUBLIC_SUPABASE_ANON_KEY='anon-de-mentira'" "OWNER_EMAIL='dono@exemplo.com'" \
    "APP_IMAGE='ghcr.io/vinigaspare/nautilus-app:abc1234'" \
    "WORKER_IMAGE='ghcr.io/vinigaspare/nautilus-worker:abc1234'" \
    "SCHEDULER_IMAGE='ghcr.io/vinigaspare/nautilus-scheduler:abc1234'" > "$1/.env.maestro"
}

subir() {  # subir <dir> <saída> → rc
  local rc=0
  ( cd "$1" && DUBLE_LOG="$1/docker.log" bash maestro/subir.sh ) > "$2" 2>&1 < /dev/null || rc=$?
  printf '%s' "$rc"
}

echo "instalação nova, sem escolha: nasce só por convite, no .env e no banco:"
A="$WORK/a"; arvore "$A"
RC="$(subir "$A" "$WORK/a.txt")"
check "o script chegou ao fim" igual "$RC" 0
check "o .env gerado declara SIGNUP_MODE='so_convite'" contem "$A/.env" "SIGNUP_MODE='so_convite'"
check "a linha de platform_settings é semeada com so_convite" \
  contem "$A/docker.log" "insert into public.platform_settings (id, signup_mode) values (1, 'so_convite') on conflict (id) do nothing;"
grep -F 'platform_settings' "$A/docker.log" > "$WORK/a-ps.log" || true
check "e nunca sobrescreve a linha que já existe (nada de update nela)" nao_contem "$WORK/a-ps.log" "update"

echo "o .env.maestro escolheu aberto: a escolha vence o padrão:"
B="$WORK/b"; arvore "$B"
printf '%s\n' "SIGNUP_MODE='aberto'" >> "$B/.env.maestro"
RC="$(subir "$B" "$WORK/b.txt")"
check "o script chegou ao fim" igual "$RC" 0
check "o .env mantém aberto" contem "$B/.env" "SIGNUP_MODE='aberto'"
check "a semente do banco é aberto (e só vale se não houver linha)" \
  contem "$B/docker.log" "values (1, 'aberto') on conflict (id) do nothing;"
check "nenhuma semente so_convite" nao_contem "$B/docker.log" "'so_convite'"

echo "rodar de novo: o .env anterior traz a escolha e ela continua:"
RC="$(subir "$B" "$WORK/b2.txt")"
sed -i.bak "/^SIGNUP_MODE=/d" "$B/.env.maestro"
RC2="$(subir "$B" "$WORK/b3.txt")"
check "o script chegou ao fim nas duas vezes" igual "$RC$RC2" 00
check "sem a variável no .env.maestro, o .env anterior segura o aberto" contem "$B/.env" "SIGNUP_MODE='aberto'"

[ "$FAILS" -eq 0 ] || { echo "✖ $FAILS falha(s)" >&2; exit 1; }
echo "ok: a instalação Maestro nasce só por convite e respeita a escolha que já existe"
