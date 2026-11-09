#!/usr/bin/env bash
# O restore devolve as permissões do banco, não só os dados.
#
#   bash tests/shell/restore-reaplica-permissoes.test.sh
#
# O dump do backup.sh sai com `--no-privileges`: nenhum GRANT nem REVOKE viaja
# nele, e num Supabase o default ACL de `public` concede tudo aos papéis do
# PostgREST. As regras moram no `baseline.sql` (idempotente). Este teste prova
# que, depois de a conferência do resultado fechar, o restore.sh reaplica o
# baseline pela MESMA conta do restore e da atualização; que, sem o arquivo,
# avisa em vez de dizer que está tudo pronto; e que um baseline que não aplica
# inteiro vira aviso com o comando de conserto.
#
# Nada aqui toca a máquina de quem roda: `docker` é um dublê que registra o que
# recebe, e o dump é um .sql.gz de mentira com dois blocos COPY.
set -uo pipefail
unset COMPOSE_PROJECT_NAME PSQL_DOCKER_NETWORK REVERSE_PROXY SINGLE_SERVER

ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
KIT_DIR="$ROOT/hostgator-setup-kit"
WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT

FAILS=0
check() {  # check <descrição> <comando...>
  if "${@:2}"; then printf '  ✓ %s\n' "$1"; else printf '  ✗ %s\n' "$1"; FAILS=$((FAILS + 1)); fi
}
igual() { [ "$1" = "$2" ] || { printf '    esperado [%s], veio [%s]\n' "$2" "$1"; return 1; }; }
contem() { grep -qF -- "$2" "$1" || { printf '    [%s] não está em %s\n' "$2" "$1"; return 1; }; }
nao_contem() { ! grep -qF -- "$2" "$1" || { printf '    [%s] apareceu em %s\n' "$2" "$1"; return 1; }; }

# ── Dublê de docker ──────────────────────────────────────────────────────────
# Responde a checagem de banco vazio (0 tabelas), as duas consultas da
# conferência (o banco tem o que o dump declara) e o psql do restore. O psql do
# baseline (`-f /b.sql`) responde conforme DUBLE_BASELINE: `ok` (só "já existe")
# ou `quebra` (um erro que retentativa não cura).
export DUBLE_LOG="$WORK/docker.log"
mkdir -p "$WORK/bin"
{
  printf '#!/usr/bin/env bash\nDUBLE_LOG=%q\n' "$DUBLE_LOG"
  cat <<'STUB'
printf '%s\n' "$*" >> "$DUBLE_LOG"
case " $* " in *" psql "*) ;; *) exit 0 ;; esac
case " $* " in
  *"/*conf-tabelas*/"*) printf '%s\n' 'public.contacts' 'auth.users'; exit 0 ;;
  *"/*conf-linhas*/"*)  printf '%s\n' 'public.contacts|2' 'auth.users|1'; exit 0 ;;
  *" -f /b.sql"*)
    case "${DUBLE_BASELINE:-ok}" in
      quebra) printf 'ERROR:  permission denied for function fn_x\n' ;;
      *)      printf 'ERROR:  relation "contacts" already exists\n' ;;
    esac
    exit 0 ;;
esac
for a in "$@"; do
  case "$a" in *pg_tables*) printf '0\n'; exit 0 ;; esac
done
cat > /dev/null
printf 'ERROR:  schema "auth" already exists\n' >&2
exit 0
STUB
} > "$WORK/bin/docker"
chmod +x "$WORK/bin/docker"
PATH="$WORK/bin:$PATH"

dump() {
  { printf '%s\n' '-- dump do backup.sh (sem --clean)' \
    'COPY public.contacts (id) FROM stdin;' \
    '11111111-1111-1111-1111-111111111111' \
    '22222222-2222-2222-2222-222222222222' \
    '\.' \
    'COPY auth.users (id) FROM stdin;' \
    '33333333-3333-3333-3333-333333333333' \
    '\.'; } | gzip > "$1"
}

projeto() {  # projeto <dir> [com_baseline]
  mkdir -p "$1/backups"
  : > "$1/docker-compose.prod.yml"
  printf '%s\n' 'SUPABASE_DB_URL="postgresql://postgres:***@db.projeto.supabase.co:5432/postgres"' \
    'NEXT_PUBLIC_SUPABASE_URL="https://projeto.supabase.co"' > "$1/.env"
  dump "$1/backups/db-20261104-030000.sql.gz"
  if [ "${2:-}" = com_baseline ]; then
    mkdir -p "$1/supabase"
    printf '%s\n' '-- baseline de mentira' > "$1/supabase/baseline.sql"
  fi
}

rodar_restore() {  # rodar_restore <saída> <projeto> → rc
  local rc=0
  ( cd "$2" && printf 'RESTAURAR\n' \
      | BASELINE_TENTATIVAS=1 BASELINE_ESPERA_S=0 \
        bash "$KIT_DIR/restore.sh" backups/db-20261104-030000.sql.gz ) > "$1" 2>&1 || rc=$?
  printf '%s' "$rc"
}

COM="$WORK/com"; projeto "$COM" com_baseline
SEM="$WORK/sem"; projeto "$SEM"

echo "com o baseline na pasta: o restore reaplica as permissões depois de conferir os dados:"
: > "$DUBLE_LOG"
RC="$(rodar_restore "$WORK/com.txt" "$COM")"
check "sai com rc 0" igual "$RC" 0
check "imprime '✓ banco restaurado'" contem "$WORK/com.txt" "✓ banco restaurado"
check "o baseline foi aplicado (psql -f com o arquivo do projeto montado)" \
  contem "$DUBLE_LOG" "$COM/supabase/baseline.sql:/b.sql:ro"
check "pela MESMA conta do restore e da atualização" \
  igual "$(grep -F -- '-f /b.sql' "$DUBLE_LOG" | grep -c 'psql postgresql://postgres:')" 1
check "e DEPOIS da conferência do resultado (a última consulta antes dele é a das linhas)" \
  igual "$(grep -n -e 'conf-linhas' -e '/b.sql' "$DUBLE_LOG" | tail -1 | grep -c '/b.sql')" 1
check "anuncia que as permissões voltaram" contem "$WORK/com.txt" "✓ permissões do banco reaplicadas"

echo "baseline que não aplica inteiro: aviso com o comando, sem anunciar as permissões:"
RC_Q="$(DUBLE_BASELINE=quebra rodar_restore "$WORK/quebra.txt" "$COM")"
check "os dados já voltaram: rc 0" igual "$RC_Q" 0
check "não diz que as permissões voltaram" nao_contem "$WORK/quebra.txt" "✓ permissões do banco reaplicadas"
check "diz que as permissões podem estar abertas" contem "$WORK/quebra.txt" "as permissões podem estar abertas"
check "mostra o erro que não aplicou" contem "$WORK/quebra.txt" "permission denied for function fn_x"
check "aponta o update.sh antes de abrir o app" contem "$WORK/quebra.txt" "update.sh --force"

echo "sem o baseline na pasta: aviso, nunca silêncio:"
: > "$DUBLE_LOG"
RC_S="$(rodar_restore "$WORK/sem.txt" "$SEM")"
check "sai com rc 0 (os dados voltaram)" igual "$RC_S" 0
check "nenhum psql -f foi tentado" igual "$(grep -c -F -- '-f /b.sql' "$DUBLE_LOG")" 0
check "avisa que as permissões não foram reaplicadas" \
  contem "$WORK/sem.txt" "as permissões do banco"
check "e aponta o update.sh" contem "$WORK/sem.txt" "update.sh --force"

[ "$FAILS" -eq 0 ] || { echo "✖ $FAILS falha(s)" >&2; exit 1; }
echo "ok: o restore.sh reaplica as permissões do banco depois de conferir os dados"
