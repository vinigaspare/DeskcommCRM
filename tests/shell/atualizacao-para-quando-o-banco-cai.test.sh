#!/usr/bin/env bash
# O update.sh NÃO troca a imagem quando o banco caiu em todas as passadas.
#
#   bash tests/shell/atualizacao-para-quando-o-banco-cai.test.sh
#
# O defeito: conexão perdida contava só como "disputa". Com as três passadas
# mortas por conexão, BANCO_RESTANTE ficava vazio (repetir "cura" disputa), a
# conferência das regras via as regras da versão anterior de pé, e o passo 5
# gravava a imagem nova por cima de um schema que não chegou.
#
# O que está sob prova:
#   1. `banco_caiu_na_conexao` reconhece a sobra de três passadas mortas por
#      conexão, produzida pela própria `reaplicar_baseline` com um dublê de docker;
#   2. e não reconhece deadlock que sobrou (o psql chegou ao fim), erro de
#      permissão (outro caminho já para), nem sobra vazia;
#   3. o bloco do update.sh que usa a sonda PARA (sai 1) antes de qualquer coisa
#      depois dele, e está escrito ANTES de `gravar_imagens .env`.
set -uo pipefail

RAIZ="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT
UPDATE="$RAIZ/hostgator-setup-kit/update.sh"

FAILS=0
check() {
  if "${@:2}"; then printf '  ✓ %s\n' "$1"; else printf '  ✗ %s\n' "$1"; FAILS=$((FAILS + 1)); fi
}
e_igual() { [ "$1" = "$2" ]; }

# Dublê de docker: cada aplicação do baseline consome a próxima passada do roteiro.
mkdir -p "$WORK/bin"
cat > "$WORK/bin/docker" <<'STUB'
#!/usr/bin/env bash
case " $* " in
  *" -f /b.sql "*)
    n=$(( $(cat "$ROTEIRO/n" 2>/dev/null || echo 0) + 1 ))
    printf '%s' "$n" > "$ROTEIRO/n"
    [ -f "$ROTEIRO/passada.$n" ] && cat "$ROTEIRO/passada.$n"
    exit "$(cat "$ROTEIRO/saida.$n" 2>/dev/null || echo 0)" ;;
esac
exit 0
STUB
chmod +x "$WORK/bin/docker"
printf 'select 1;\n' > "$WORK/baseline.sql"

# caso <nome> <saída de cada passada> <código de saída de cada passada>
# Roda a reaplicação e a sonda num bash filho, como o update.sh faz.
caso() {
  local roteiro="$WORK/roteiro.$1" n
  rm -rf "$roteiro"; mkdir -p "$roteiro"
  for n in 1 2 3; do
    printf '%s\n' "$2" > "$roteiro/passada.$n"
    printf '%s' "$3" > "$roteiro/saida.$n"
  done
  bash -c '
    export PATH="$1/bin:$PATH" ROTEIRO="$2" BASELINE_ESPERA_S=0
    export SUPABASE_DB_URL="postgresql://postgres:x@db.exemplo:5432/postgres"
    export RODADA_DO_BANCO_ARQUIVO="$1/rodada.txt"
    source "$3/hostgator-setup-kit/_common.sh" >/dev/null 2>&1
    reaplicar_baseline "$1/baseline.sql" >/dev/null 2>&1 || true
    if banco_caiu_na_conexao "$BASELINE_INESPERADO"; then printf para; else printf segue; fi
  ' _ "$WORK" "$roteiro" "$RAIZ"
}

echo "── 1. Três passadas mortas por conexão: a sonda manda parar"
check "servidor que fecha a conexão no meio" e_igual \
  "$(caso cai 'psql:/b.sql:9000: server closed the connection unexpectedly
	This probably means the server terminated abnormally' 2)" para
check "servidor que recusa a conexão" e_igual \
  "$(caso recusa 'psql: error: connection to server at "db.exemplo" (10.0.0.5), port 5432 failed: Connection refused
	Is the server running on that host and accepting TCP/IP connections?' 2)" para
check "psql que sai com erro sem frase de conexão (não chegou ao fim)" e_igual \
  "$(caso sem-frase 'algo morreu' 1)" para

echo "── 2. O que não é queda de conexão não aciona esta parada"
check "deadlock que sobrou, com o psql chegando ao fim" e_igual \
  "$(caso deadlock 'psql:/b.sql:16766: ERROR:  deadlock detected' 0)" segue
check "erro de permissão (quem para é BANCO_RESTANTE)" e_igual \
  "$(caso permissao 'psql:/b.sql:10: ERROR:  permission denied for schema public' 0)" segue
check "banco limpo" e_igual "$(caso limpo '' 0)" segue

echo "── 3. O bloco do update.sh para antes de trocar a imagem"
linha_sonda="$(grep -n 'banco_caiu_na_conexao "\$BANCO_INCOMPLETO"' "$UPDATE" | head -1 | cut -d: -f1)"
linha_regras="$(grep -n 'REGRAS_FALTANDO="\$faltando"' "$UPDATE" | head -1 | cut -d: -f1)"
linha_imagem="$(grep -n '^gravar_imagens \.env' "$UPDATE" | head -1 | cut -d: -f1)"
check "o update.sh consulta a sonda" test -n "$linha_sonda"
check "  depois da conferência das regras de isolamento" test "${linha_sonda:-0}" -gt "${linha_regras:-999999}"
check "  e antes de gravar a imagem nova no .env" test "${linha_sonda:-999999}" -lt "${linha_imagem:-0}"

# O bloco de verdade, recortado do arquivo e executado com uma sobra de conexão:
# tem de sair 1 e não chegar à linha seguinte.
bloco="$(awk -v ini="$linha_sonda" 'NR >= ini { print; if ($0 ~ /^fi[[:space:]]*$/) exit }' "$UPDATE")"
rc=0
saida="$(bash -c '
  set -euo pipefail
  source "$1/hostgator-setup-kit/_common.sh" >/dev/null 2>&1
  BANCO_INCOMPLETO="a aplicação não chegou ao fim do arquivo (o psql saiu com código 2): server closed the connection unexpectedly"
  BASELINE_PASSADAS=3 TARGET_TAG=v9.9.9
  eval "$2"
  echo CHEGOU_NA_TROCA_DA_IMAGEM
' _ "$RAIZ" "$bloco" 2>&1)" || rc=$?
check "o bloco sai com erro" e_igual "$rc" 1
check "  e não chega à troca da imagem" test -z "$(grep CHEGOU_NA_TROCA_DA_IMAGEM <<<"$saida")"
check "  e diz que o app segue na versão anterior" test -n "$(grep 'continua na versão anterior' <<<"$saida")"

rc=0
saida="$(bash -c '
  set -euo pipefail
  source "$1/hostgator-setup-kit/_common.sh" >/dev/null 2>&1
  BANCO_INCOMPLETO="" BASELINE_PASSADAS=1 TARGET_TAG=v9.9.9
  eval "$2"
  echo CHEGOU_NA_TROCA_DA_IMAGEM
' _ "$RAIZ" "$bloco" 2>&1)" || rc=$?
check "com o banco limpo, o mesmo bloco deixa seguir" test -n "$(grep CHEGOU_NA_TROCA_DA_IMAGEM <<<"$saida")"

echo
if [ "$FAILS" -eq 0 ]; then echo "tudo verde"; else echo "$FAILS falha(s)"; exit 1; fi
