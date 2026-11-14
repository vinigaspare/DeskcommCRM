#!/usr/bin/env bash
# O restore reaplica os apagamentos a pedido (LGPD) do banco que ele substitui.
#
#   bash tests/shell/restore-reaplica-apagamentos.test.sh
#
# Um backup é o banco de um dia: quem pediu para ser apagado depois desse dia
# está inteiro nele. Com BANCO_ANTERIOR (a connection string do banco anterior,
# ou um dump dele), o restore.sh copia a lista de apagamentos desse banco para
# um esquema à parte do banco de destino ANTES de restaurar, e DEPOIS de tudo
# voltar roda `reaplicar-apagamentos.sql` (a anonimização do produto). O SQL em
# si é provado contra um Postgres de verdade em tests/invariants/lote7-kit.test.ts;
# aqui se prova a ORDEM e as recusas: sem a lista não se restaura, um erro
# depois do restore ainda reaplica, e o esquema à parte nunca fica para trás.
#
# Nada aqui toca a máquina de quem roda: `docker` é um dublê que registra o que
# recebe, e os dumps são .sql.gz de mentira.
set -uo pipefail
unset COMPOSE_PROJECT_NAME PSQL_DOCKER_NETWORK REVERSE_PROXY SINGLE_SERVER BANCO_ANTERIOR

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
# linha do primeiro registro do log que contém o texto (0 = ausente)
linha() { local n; n="$(grep -nF -- "$2" "$1" | head -1 | cut -d: -f1)"; printf '%s' "${n:-0}"; }
antes() { [ "$1" -gt 0 ] && [ "$2" -gt 0 ] && [ "$1" -lt "$2" ] || { printf '    ordem errada: %s não vem antes de %s\n' "$1" "$2"; return 1; }; }

ANTERIOR_URL="postgresql://postgres:***@db.anterior.supabase.co:5432/postgres"
ORG="aaaaaaaa-0000-4000-8000-000000000001"
APAGADO="bbbbbbbb-0000-4000-8000-000000000001"
VIVO="bbbbbbbb-0000-4000-8000-000000000002"

# ── Dublê de docker ──────────────────────────────────────────────────────────
# Cada chamada vai para o log. Os marcadores /*apagamentos-*/ e o `-f` do SQL
# identificam os passos; o psql do restore é o que não tem -c nem -f e lê o
# dump pelo stdin (registrado como RESTORE). O que o restore.sh carrega no
# esquema à parte é guardado em $WORK/carga-<tabela>.
export DUBLE_LOG="$WORK/docker.log" DUBLE_DIR="$WORK"
mkdir -p "$WORK/bin"
cat > "$WORK/bin/docker" <<'STUB'
#!/usr/bin/env bash
printf '%s\n' "$*" >> "$DUBLE_LOG"
case " $* " in *" psql "*) ;; *" alpine:"*) [ "${DUBLE_ALPINE:-ok}" = falha ] && exit 1; exit 0 ;; *) exit 0 ;; esac
case " $* " in
  *"/*conf-tabelas*/"*) printf '%s\n' 'public.contacts' 'auth.users'; exit 0 ;;
  *"/*conf-linhas*/"*)  printf '%s\n' 'public.contacts|2' 'auth.users|1'; exit 0 ;;
  *" -f /b.sql"*) printf 'ERROR:  relation "contacts" already exists\n'; exit 0 ;;
  *"/*apagamentos-preparar*/"*) [ "${DUBLE_PREPARAR:-ok}" = falha ] && exit 1; exit 0 ;;
  *"/*apagamentos-origem*/"*)
    [ "${DUBLE_ORIGEM:-true|true}" = falha ] && { echo 'could not connect' >&2; exit 2; }
    printf '%s\n' "${DUBLE_ORIGEM:-true|true}"; exit 0 ;;
  *"from public.contacts) to stdout"*)
    printf '%s\t%s\tt\n' bbbbbbbb-0000-4000-8000-000000000001 aaaaaaaa-0000-4000-8000-000000000001
    printf '%s\t%s\tf\n' bbbbbbbb-0000-4000-8000-000000000002 aaaaaaaa-0000-4000-8000-000000000001
    exit 0 ;;
  *"from public.lgpd_marcas_de_apagamento) to stdout"*)
    printf 'cccccccc-0000-4000-8000-000000000001\taaaaaaaa-0000-4000-8000-000000000001\t\\\\x01\t\\\\x02\t\\N\t2026-11-01 10:00:00+00\n'
    exit 0 ;;
  *".contatos (id, organization_id, is_anonymized) from stdin"*) cat > "$DUBLE_DIR/carga-contatos"; exit 0 ;;
  *".marcas (id, organization_id, sal, marca_telefone, marca_lid, created_at) from stdin"*)
    cat > "$DUBLE_DIR/carga-marcas"; exit 0 ;;
  *"/*apagamentos-contar*/"*) printf '1|1\n'; exit 0 ;;
  *"/*apagamentos-limpar*/"*) exit 0 ;;
  *" -f /apagamentos.sql"*)
    case "${DUBLE_REAPLICAR:-ok}" in
      ok)    printf 'reaplicados|1\n' ;;
      falha) printf 'reaplicados|0\nfalha|aaaaaaaa-0000-4000-8000-000000000001|bbbbbbbb-0000-4000-8000-000000000001|P0001\n' ;;
      erro)  printf 'ERROR:  a lista de apagamentos do banco anterior não foi carregada\n'; exit 3 ;;
    esac
    exit 0 ;;
esac
for a in "$@"; do
  case "$a" in *pg_tables*) printf '0\n'; exit 0 ;; esac
done
cat > /dev/null
printf 'RESTORE\n' >> "$DUBLE_LOG"
exit 0
STUB
chmod +x "$WORK/bin/docker"
PATH="$WORK/bin:$PATH"

dump() {  # dump <arquivo> [com_marcas]
  { printf '%s\n' '-- dump do backup.sh (sem --clean)' \
      'COPY public.contacts (name, id, is_anonymized, organization_id) FROM stdin;'
    printf 'Cliente Anonimizado #x\t%s\tt\t%s\n' "$APAGADO" "$ORG"
    printf 'Maria\t%s\tf\t%s\n' "$VIVO" "$ORG"
    printf '%s\n' '\.'
    if [ "${2:-}" = com_marcas ]; then
      printf '%s\n' 'COPY public.lgpd_marcas_de_apagamento (id, organization_id, sal, marca_telefone, marca_lid, created_at) FROM stdin;'
      printf 'cccccccc-0000-4000-8000-000000000001\t%s\t\\\\x01\t\\\\x02\t\\N\t2026-11-01 10:00:00+00\n' "$ORG"
      printf '%s\n' '\.'
    fi
    printf '%s\n' 'COPY auth.users (id) FROM stdin;' '33333333-3333-3333-3333-333333333333' '\.'; } | gzip > "$1"
}

projeto() {  # projeto <dir>
  mkdir -p "$1/backups" "$1/supabase"
  : > "$1/docker-compose.prod.yml"
  printf '%s\n' 'SUPABASE_DB_URL="postgresql://postgres:***@db.destino.supabase.co:5432/postgres"' \
    'NEXT_PUBLIC_SUPABASE_URL="https://destino.supabase.co"' > "$1/.env"
  printf '%s\n' '-- baseline de mentira' > "$1/supabase/baseline.sql"
  { printf '%s\n' 'COPY public.contacts (id) FROM stdin;' '11111111-1111-1111-1111-111111111111' \
      '22222222-2222-2222-2222-222222222222' '\.' \
      'COPY auth.users (id) FROM stdin;' '33333333-3333-3333-3333-333333333333' '\.'; } \
    | gzip > "$1/backups/db-20261104-030000.sql.gz"
}

rodar() {  # rodar <saída> <confirmação> <args do restore...> → rc
  local saida="$1" conf="$2" rc=0; shift 2
  : > "$DUBLE_LOG"; rm -f "$WORK"/carga-*
  ( cd "$P" && printf '%s\n' "$conf" \
      | BASELINE_TENTATIVAS=1 BASELINE_ESPERA_S=0 bash "$KIT_DIR/restore.sh" "$@" ) > "$saida" 2>&1 || rc=$?
  printf '%s' "$rc"
}

P="$WORK/proj"; projeto "$P"
DUMP=backups/db-20261104-030000.sql.gz

echo "com BANCO_ANTERIOR (connection string): a lista sai antes do restore e volta depois:"
RC="$(BANCO_ANTERIOR="$ANTERIOR_URL" rodar "$WORK/a.txt" RESTAURAR "$DUMP")"
L="$DUBLE_LOG"; cp "$L" "$WORK/a.log"; L="$WORK/a.log"
check "sai com rc 0" igual "$RC" 0
check "prepara o esquema à parte ANTES do restore" antes "$(linha "$L" apagamentos-preparar)" "$(linha "$L" RESTORE)"
check "lê o banco anterior ANTES do restore" antes "$(linha "$L" apagamentos-origem)" "$(linha "$L" RESTORE)"
check "copia os contatos do banco anterior antes do restore" antes "$(linha "$L" 'from public.contacts) to stdout')" "$(linha "$L" RESTORE)"
check "e as marcas de apagamento" antes "$(linha "$L" 'from public.lgpd_marcas_de_apagamento) to stdout')" "$(linha "$L" RESTORE)"
check "a carga dos contatos chegou ao destino" igual "$(cut -f1,3 "$WORK/carga-contatos" 2>/dev/null | tr '\t\n' ':,')" "$APAGADO:t,$VIVO:f,"
check "reaplica DEPOIS do baseline" antes "$(linha "$L" ' -f /b.sql')" "$(linha "$L" ' -f /apagamentos.sql')"
check "o SQL de reaplicar é o do kit" contem "$L" "$KIT_DIR/reaplicar-apagamentos.sql:/apagamentos.sql:ro"
check "o banco anterior só é lido, nunca restaurado nem reaplicado" \
  igual "$(grep -F 'db.anterior' "$L" | grep -c -e ' -f ' -e 'from stdin' || true)" 0
check "o esquema à parte é apagado no fim" antes "$(linha "$L" ' -f /apagamentos.sql')" "$(grep -nF apagamentos-limpar "$L" | tail -1 | cut -d: -f1)"
check "diz quantos voltaram a ser anonimizados" contem "$WORK/a.txt" "✓ apagamentos reaplicados: 1 titular(es)"
check "e não avisa que faltou o banco anterior" nao_contem "$WORK/a.txt" "Sem BANCO_ANTERIOR"

echo "com BANCO_ANTERIOR (dump do banco anterior): as colunas saem pelo nome, na ordem pedida:"
dump "$WORK/anterior.sql.gz" com_marcas
RC="$(BANCO_ANTERIOR="$WORK/anterior.sql.gz" rodar "$WORK/b.txt" RESTAURAR "$DUMP")"
check "sai com rc 0" igual "$RC" 0
check "contatos: id, organização, anonimizado" \
  igual "$(tr '\t\n' ':,' < "$WORK/carga-contatos")" "$APAGADO:$ORG:t,$VIVO:$ORG:f,"
check "marcas: a linha do dump inteira, sem mexer no bytea" \
  igual "$(cut -f1,3 "$WORK/carga-marcas" | tr '\t\n' ':,')" 'cccccccc-0000-4000-8000-000000000001:\\x01,'
check "nenhuma conexão ao banco anterior (a origem é o arquivo)" igual "$(grep -c apagamentos-origem "$DUBLE_LOG" || true)" 0
check "reaplica" contem "$DUBLE_LOG" " -f /apagamentos.sql"

echo "dump de antes das marcas existirem: segue só com os contatos:"
dump "$WORK/antigo.sql.gz"
RC="$(BANCO_ANTERIOR="$WORK/antigo.sql.gz" rodar "$WORK/c.txt" RESTAURAR "$DUMP")"
check "sai com rc 0" igual "$RC" 0
check "marcas: carga vazia" igual "$(wc -c < "$WORK/carga-marcas" | tr -d ' ')" 0
check "reaplica" contem "$DUBLE_LOG" " -f /apagamentos.sql"

echo "sem BANCO_ANTERIOR: o restore de sempre, com o aviso antes e depois:"
RC="$(rodar "$WORK/d.txt" RESTAURAR "$DUMP")"
check "sai com rc 0" igual "$RC" 0
check "restaura" contem "$DUBLE_LOG" RESTORE
check "não cria esquema nem reaplica" igual "$(grep -c -e apagamentos- -e /apagamentos.sql "$DUBLE_LOG" || true)" 0
check "avisa antes da confirmação" antes "$(linha "$WORK/d.txt" 'Sem BANCO_ANTERIOR')" "$(linha "$WORK/d.txt" '✓ banco restaurado')"
check "e no fim, com o comando de reaplicar" contem "$WORK/d.txt" "restore.sh --reaplicar-apagamentos"

echo "banco anterior que não responde: nada é restaurado:"
RC="$(DUBLE_ORIGEM=falha BANCO_ANTERIOR="$ANTERIOR_URL" rodar "$WORK/e.txt" RESTAURAR "$DUMP")"
check "sai com erro" igual "$([ "$RC" -ne 0 ] && echo sim)" sim
check "o restore não foi chamado" nao_contem "$DUBLE_LOG" RESTORE
check "diz que nada foi restaurado" contem "$WORK/e.txt" "nada foi restaurado"
check "o esquema à parte não fica para trás" contem "$DUBLE_LOG" apagamentos-limpar

echo "banco anterior sem a tabela de contatos (o destino vazio, por engano): recusa:"
RC="$(DUBLE_ORIGEM='false|false' BANCO_ANTERIOR="$ANTERIOR_URL" rodar "$WORK/f.txt" RESTAURAR "$DUMP")"
check "sai com erro" igual "$([ "$RC" -ne 0 ] && echo sim)" sim
check "o restore não foi chamado" nao_contem "$DUBLE_LOG" RESTORE

echo "BANCO_ANTERIOR que não é connection string nem dump: recusa antes de tudo:"
RC="$(BANCO_ANTERIOR="nao-existe.sql.gz" rodar "$WORK/g.txt" RESTAURAR "$DUMP")"
check "sai com erro" igual "$([ "$RC" -ne 0 ] && echo sim)" sim
check "nenhum psql foi chamado" igual "$(grep -c ' psql ' "$DUBLE_LOG" || true)" 0

echo "um titular que não foi anonimizado de novo: o restore sai com erro e nomeia quem:"
RC="$(DUBLE_REAPLICAR=falha BANCO_ANTERIOR="$ANTERIOR_URL" rodar "$WORK/h.txt" RESTAURAR "$DUMP")"
check "sai com erro" igual "$RC" 1
check "nomeia organização e contato (só ids)" contem "$WORK/h.txt" "$ORG|$APAGADO|P0001"
check "aponta o comando para repetir" contem "$WORK/h.txt" "restore.sh --reaplicar-apagamentos"
check "não anuncia que reaplicou" nao_contem "$WORK/h.txt" "✓ apagamentos reaplicados"
check "reaplicar não é tentado duas vezes" igual "$(grep -c ' -f /apagamentos.sql' "$DUBLE_LOG")" 1

echo "o SQL de reaplicar quebra: erro, e o esquema à parte sai:"
RC="$(DUBLE_REAPLICAR=erro BANCO_ANTERIOR="$ANTERIOR_URL" rodar "$WORK/i.txt" RESTAURAR "$DUMP")"
check "sai com erro" igual "$RC" 1
check "diz que não reaplicou" contem "$WORK/i.txt" "NÃO foram reaplicados"
check "o esquema à parte não fica para trás" antes "$(linha "$DUBLE_LOG" ' -f /apagamentos.sql')" "$(grep -nF apagamentos-limpar "$DUBLE_LOG" | tail -1 | cut -d: -f1)"

echo "erro DEPOIS de o banco voltar (as sessões do WhatsApp): os apagamentos ainda são reaplicados:"
mkdir -p "$WORK/w"; : > "$WORK/w/sessao"; tar czf "$P/backups/waha-20261104-030000.tgz" -C "$WORK/w" .
RC="$(DUBLE_ALPINE=falha BANCO_ANTERIOR="$ANTERIOR_URL" rodar "$WORK/j.txt" RESTAURAR "$DUMP")"
rm -f "$P/backups/waha-20261104-030000.tgz"
check "sai com erro (as sessões falharam)" igual "$([ "$RC" -ne 0 ] && echo sim)" sim
check "o banco voltou" contem "$DUBLE_LOG" RESTORE
check "e os apagamentos foram reaplicados mesmo assim" contem "$WORK/j.txt" "✓ apagamentos reaplicados: 1 titular(es)"

echo "só reaplicar, com o banco já restaurado (--reaplicar-apagamentos):"
RC="$(BANCO_ANTERIOR="$ANTERIOR_URL" rodar "$WORK/k.txt" REAPLICAR --reaplicar-apagamentos)"
check "sai com rc 0" igual "$RC" 0
check "não restaura nada" nao_contem "$DUBLE_LOG" RESTORE
check "copia a lista e reaplica" antes "$(linha "$DUBLE_LOG" 'from public.contacts) to stdout')" "$(linha "$DUBLE_LOG" ' -f /apagamentos.sql')"
RC="$(BANCO_ANTERIOR="$ANTERIOR_URL" rodar "$WORK/l.txt" nao --reaplicar-apagamentos)"
check "sem a confirmação, cancela" igual "$([ "$RC" -ne 0 ] && echo sim)" sim
check "e não anonimiza nada" igual "$(grep -c ' -f /apagamentos.sql' "$DUBLE_LOG" || true)" 0
RC="$(rodar "$WORK/m.txt" REAPLICAR --reaplicar-apagamentos)"
check "sem BANCO_ANTERIOR, recusa com o uso" contem "$WORK/m.txt" "BANCO_ANTERIOR=<connection string"

[ "$FAILS" -eq 0 ] || { echo "✖ $FAILS falha(s)" >&2; exit 1; }
echo "ok: o restore.sh reaplica os apagamentos do banco anterior, e não restaura sem a lista pedida"
