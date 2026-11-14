#!/usr/bin/env bash
# Restaura o banco a partir de um dump gerado pelo backup.sh.
# Só restaura num banco VAZIO: num banco que já tem as tabelas do sistema ele
# para antes, sem alterar nada (#2120) — ver a checagem abaixo.
#
# ⚠ O dump do backup.sh sai SEM --clean: não traz DROP/TRUNCATE nem IF NOT
# EXISTS, e ele traz os schemas internos (auth, storage, realtime, vault) e
# extensões como pg_net — então "already exists" e "extension is not
# available" aparecem também num banco VAZIO. Por isso a checagem abaixo é a
# que decide: se public já tem tabelas, paramos ANTES do psql com mensagem
# própria (#2120), em vez de dizer "✓ banco restaurado" sobre ~2.800 erros.
#
# As flags `-v ON_ERROR_STOP=1 --single-transaction` saíram daqui por medição
# do mantenedor em 03/10: elas fazem o restore falhar também em banco vazio
# (rc=3, 0 tabelas) em Supabase novo, Postgres 17 puro e database nova — o
# caminho que hoje funciona deixaria de funcionar. Sem elas, o psql avisa e
# segue, saindo 0 também quando NÃO restaurou (#2381: 2.887 `permission
# denied` e o script imprimia "✓ banco restaurado"). Por isso o veredito não é
# o rc do psql — e, desde a reescrita pedida pelo mantenedor em 16/10, também
# não é a leitura dos erros impressos: é a CONFERÊNCIA DO RESULTADO,
# logo abaixo, contra os blocos COPY do próprio dump. A conexão é a MESMA da
# atualização (url_do_restore → url_do_schema, #2381): o dono esperado.
#
#   bash hostgator-setup-kit/restore.sh backups/db-20260702-030000.sql.gz
#
# ── QUEM FOI APAGADO A PEDIDO CONTINUA APAGADO ──────────────────────────────
#
# Um backup é o banco de um dia. Quem pediu para ser apagado (LGPD) DEPOIS
# desse dia está inteiro nele, e restaurar sem mais nada traria a pessoa de
# volta. Por isso o restore reaplica os apagamentos do banco que ele substitui:
#
#   BANCO_ANTERIOR=<connection string do banco anterior, ou um db-*.sql.gz
#                   tirado dele pelo backup.sh agora, antes da troca>
#
# Antes de restaurar, a lista de apagamentos desse banco (todo contato com a
# marca de anonimizado e as marcas de apagamento, `lgpd_marcas_de_apagamento`)
# é copiada para um esquema à parte DENTRO do banco que vai ser restaurado
# (`deskcomm_restauracao`); depois do restore, `reaplicar-apagamentos.sql`
# anonimiza de novo quem está nela, pela função de anonimização do produto, e o
# esquema é apagado. Nada da lista é gravado fora do banco.
#
# Sem BANCO_ANTERIOR o restore segue como antes e AVISA, antes da confirmação e
# no fim. Dá para reaplicar depois, com o banco anterior ainda à mão:
#
#   BANCO_ANTERIOR=... bash hostgator-setup-kit/restore.sh --reaplicar-apagamentos
#
# A connection string vai pelo ambiente, não pela linha de comando: é a senha
# do banco, e a linha de comando fica no histórico do shell.
KIT_DIR="$(cd "$(dirname "$0")" && pwd)"
source "$KIT_DIR/_common.sh"
enter_project

ESQUEMA_DOS_APAGAMENTOS="deskcomm_restauracao"
APAGAMENTOS_CARREGADOS=""
APAGAMENTOS_TENTADOS=""
BANCO_RESTAURADO=""

# A origem é uma connection string ou um dump do backup.sh. Qualquer outra coisa
# é recusada ANTES de tocar em qualquer banco.
origem_dos_apagamentos() {
  case "${BANCO_ANTERIOR:-}" in
    '') printf '' ;;
    postgres://*|postgresql://*) printf 'banco' ;;
    *)
      if [ -f "$BANCO_ANTERIOR" ] && gzip -t "$BANCO_ANTERIOR" 2>/dev/null; then
        printf 'dump'
      else
        printf 'invalida'
      fi ;;
  esac
}

# Lê, de um bloco COPY do dump, só as colunas pedidas e na ordem pedida, pelos
# nomes do cabeçalho do COPY (a ordem das colunas muda entre versões). Sai 3 se
# o bloco existe sem uma das colunas e 4 se a tabela não está no dump.
colunas_do_dump() {  # colunas_do_dump <dump> <schema.tabela> <col1,col2,...>
  gunzip -c "$1" 2>/dev/null | awk -F'\t' -v alvo="$2" -v quer="$3" '
    BEGIN { n = split(quer, q, ","); rc = 4 }
    !dentro && /^COPY / {
      resto = substr($0, 6)
      abre = index(resto, " (")
      nome = abre ? substr(resto, 1, abre - 1) : resto
      gsub(/"/, "", nome)
      if (nome != alvo || !abre) next
      cols = substr(resto, abre + 2)
      cols = substr(cols, 1, index(cols, ") FROM stdin;") - 1)
      m = split(cols, c, ", ")
      for (i = 1; i <= m; i++) { x = c[i]; gsub(/"/, "", x); pos[x] = i }
      for (j = 1; j <= n; j++) if (!(q[j] in pos)) { rc = 3; exit }
      dentro = 1; rc = 0
      next
    }
    dentro && /^\\\.$/ { dentro = 0; next }
    dentro {
      linha = ""
      for (j = 1; j <= n; j++) linha = linha (j > 1 ? "\t" : "") $(pos[q[j]])
      print linha
    }
    END { exit rc }
  '
}

psql_no_destino() {  # psql_no_destino <argumentos do psql...>  (stdin repassado)
  pg_container -i postgres:17-alpine psql "$(url_do_restore)" -v ON_ERROR_STOP=1 -qAt "$@"
}

apagar_esquema_dos_apagamentos() {
  psql_no_destino -c "/*apagamentos-limpar*/ drop schema if exists ${ESQUEMA_DOS_APAGAMENTOS} cascade" \
    </dev/null >/dev/null 2>&1 || true
}

# Copia a lista do banco anterior para o esquema à parte do banco de destino.
# Qualquer falha morre AQUI, antes do restore: com BANCO_ANTERIOR pedido, não
# se restaura sem a lista.
carregar_apagamentos() {
  local tipo="$1" tem n rc_awk rc_psql
  step "Guardando a lista de apagamentos (LGPD) do banco anterior"
  psql_no_destino -c "/*apagamentos-preparar*/ drop schema if exists ${ESQUEMA_DOS_APAGAMENTOS} cascade;
      create schema ${ESQUEMA_DOS_APAGAMENTOS};
      revoke all on schema ${ESQUEMA_DOS_APAGAMENTOS} from public;
      create table ${ESQUEMA_DOS_APAGAMENTOS}.contatos (id uuid not null, organization_id uuid not null, is_anonymized boolean not null);
      create table ${ESQUEMA_DOS_APAGAMENTOS}.marcas (id uuid not null, organization_id uuid not null, sal bytea not null, marca_telefone bytea, marca_lid bytea, created_at timestamptz not null);" \
    </dev/null >/dev/null \
    || die "Não consegui preparar, no banco de destino, o lugar da lista de apagamentos: nada foi restaurado."
  APAGAMENTOS_CARREGADOS=1

  if [ "$tipo" = banco ]; then
    tem="$(pg_container postgres:17-alpine psql "$BANCO_ANTERIOR" -v ON_ERROR_STOP=1 -qAt \
      -c "/*apagamentos-origem*/ select (to_regclass('public.contacts') is not null)::text || '|' || (to_regclass('public.lgpd_marcas_de_apagamento') is not null)::text" \
      </dev/null 2>/dev/null)" \
      || die "Não consegui ler o banco anterior (BANCO_ANTERIOR): nada foi restaurado. Confira a connection string."
    case "$tem" in
      true\|*) ;;
      *) die "O banco anterior (BANCO_ANTERIOR) não tem a tabela de contatos do CRM: nada foi restaurado. Confira se é o banco certo." ;;
    esac
    pg_container postgres:17-alpine psql "$BANCO_ANTERIOR" -v ON_ERROR_STOP=1 -qAt \
        -c "\\copy (select id, organization_id, is_anonymized from public.contacts) to stdout" </dev/null \
      | psql_no_destino -c "\\copy ${ESQUEMA_DOS_APAGAMENTOS}.contatos (id, organization_id, is_anonymized) from stdin" >/dev/null \
      || die "Não consegui copiar os contatos do banco anterior: nada foi restaurado."
    if [ "$tem" = "true|true" ]; then
      pg_container postgres:17-alpine psql "$BANCO_ANTERIOR" -v ON_ERROR_STOP=1 -qAt \
          -c "\\copy (select id, organization_id, sal, marca_telefone, marca_lid, created_at from public.lgpd_marcas_de_apagamento) to stdout" </dev/null \
        | psql_no_destino -c "\\copy ${ESQUEMA_DOS_APAGAMENTOS}.marcas (id, organization_id, sal, marca_telefone, marca_lid, created_at) from stdin" >/dev/null \
        || die "Não consegui copiar as marcas de apagamento do banco anterior: nada foi restaurado."
    fi
  else
    colunas_do_dump "$BANCO_ANTERIOR" public.contacts id,organization_id,is_anonymized \
      | psql_no_destino -c "\\copy ${ESQUEMA_DOS_APAGAMENTOS}.contatos (id, organization_id, is_anonymized) from stdin" >/dev/null \
      || die "O dump do banco anterior ($BANCO_ANTERIOR) não trouxe a tabela de contatos inteira: nada foi restaurado."
    # As marcas só existem a partir da versão que as criou: dump sem o bloco
    # (rc 4) é dump de antes dela, e a lista segue só com os contatos.
    set +e
    colunas_do_dump "$BANCO_ANTERIOR" public.lgpd_marcas_de_apagamento \
        id,organization_id,sal,marca_telefone,marca_lid,created_at \
      | psql_no_destino -c "\\copy ${ESQUEMA_DOS_APAGAMENTOS}.marcas (id, organization_id, sal, marca_telefone, marca_lid, created_at) from stdin" >/dev/null
    # Os dois de uma vez: a primeira atribuição já zeraria o PIPESTATUS.
    rc_awk="${PIPESTATUS[0]}|${PIPESTATUS[1]}"; rc_psql="${rc_awk#*|}"; rc_awk="${rc_awk%%|*}"
    set -e
    case "$rc_awk|$rc_psql" in
      0\|0|4\|0) ;;
      *) die "Não consegui copiar as marcas de apagamento do dump do banco anterior: nada foi restaurado." ;;
    esac
  fi

  n="$(psql_no_destino -c "/*apagamentos-contar*/ select (select count(*) from ${ESQUEMA_DOS_APAGAMENTOS}.contatos where is_anonymized) || '|' || (select count(*) from ${ESQUEMA_DOS_APAGAMENTOS}.marcas)" </dev/null 2>/dev/null)" \
    || die "Não consegui conferir a lista de apagamentos copiada: nada foi restaurado."
  c_grn "✓ lista guardada: ${n%%|*} contato(s) anonimizado(s) e ${n##*|} marca(s) de apagamento no banco anterior"
}

# Anonimiza de novo quem está na lista. Devolve 1 se algum não foi.
reaplicar_apagamentos() {
  local saida reaplicados falhas
  APAGAMENTOS_TENTADOS=1
  step "Reaplicando os apagamentos (LGPD) do banco anterior"
  if ! saida="$(pg_container -i -v "$KIT_DIR/reaplicar-apagamentos.sql:/apagamentos.sql:ro" postgres:17-alpine \
        psql "$(url_do_restore)" -v ON_ERROR_STOP=1 -qAt -f /apagamentos.sql </dev/null 2>&1)"; then
    printf '%s\n' "$saida" | tail -n 5 | sed 's/^/    /'
    c_red "✖ Os apagamentos do banco anterior NÃO foram reaplicados (erro acima)."
    apagar_esquema_dos_apagamentos
    return 1
  fi
  reaplicados="$(printf '%s\n' "$saida" | sed -n 's/^reaplicados|//p' | tail -1)"
  falhas="$(printf '%s\n' "$saida" | grep '^falha|' || true)"
  apagar_esquema_dos_apagamentos
  if [ -n "$falhas" ]; then
    printf '%s\n' "$falhas" | sed 's/^falha|/    | organização|contato|erro: /'
    c_red "✖ $(printf '%s\n' "$falhas" | grep -c .) titular(es) apagado(s) no banco anterior NÃO foram anonimizados de novo (acima)."
    return 1
  fi
  c_grn "✓ apagamentos reaplicados: ${reaplicados:-0} titular(es) apagado(s) no banco anterior anonimizado(s) de novo"
}

dica_de_reaplicar() {
  c_ylw "  Para reaplicar com o banco anterior ainda à mão (connection string ou um dump dele):"
  c_ylw "    BANCO_ANTERIOR=... bash hostgator-setup-kit/restore.sh --reaplicar-apagamentos"
}

# Qualquer saída depois de o banco voltar (o WhatsApp ou os anexos que falham
# mais abaixo, por exemplo) ainda reaplica os apagamentos: um erro ali não pode
# deixar de volta quem pediu para sair. Antes do restore, só limpa a lista.
ao_sair() {
  local rc=$?
  trap - EXIT
  if [ -n "$APAGAMENTOS_CARREGADOS" ] && [ -z "$APAGAMENTOS_TENTADOS" ]; then
    if [ -n "$BANCO_RESTAURADO" ]; then
      reaplicar_apagamentos || { dica_de_reaplicar; rc=1; }
    fi
    apagar_esquema_dos_apagamentos
  fi
  exit "$rc"
}
trap ao_sair EXIT

ORIGEM="$(origem_dos_apagamentos)"
[ "$ORIGEM" = invalida ] && die "BANCO_ANTERIOR não é uma connection string (postgresql://...) nem um dump .sql.gz íntegro: nada foi alterado."

# ── Só reaplicar (o banco já foi restaurado antes) ───────────────────────────
if [ "${1:-}" = "--reaplicar-apagamentos" ]; then
  [ -n "$ORIGEM" ] || die "Uso: BANCO_ANTERIOR=<connection string ou dump do banco anterior> bash hostgator-setup-kit/restore.sh --reaplicar-apagamentos"
  c_ylw "⚠ Isto anonimiza no banco em $NEXT_PUBLIC_SUPABASE_URL quem o banco anterior tinha apagado a pedido. Não tem volta."
  read -r -p "Digite 'REAPLICAR' para confirmar: " a
  [ "$a" = "REAPLICAR" ] || die "Cancelado."
  carregar_apagamentos "$ORIGEM"
  BANCO_RESTAURADO=1
  reaplicar_apagamentos || { dica_de_reaplicar; exit 1; }
  exit 0
fi

DUMP="${1:-}"
[ -n "$DUMP" ] && [ -f "$DUMP" ] || die "Uso: restore.sh <arquivo-db-*.sql.gz>"

# Confira os arquivos ANTES de escrever no banco ou limpar um volume. Descobrir
# um .tgz cortado só no `tar xzf` já teria apagado as sessões/anexos anteriores;
# e, com o banco restaurado, a guarda de banco vazio impediria repetir o script.
# `gzip -t` percorre também o CRC: listar nomes no tar não basta para isso.
WAHA_TAR="${DUMP/db-/waha-}"
WAHA_TAR="${WAHA_TAR%.sql.gz}.tgz"
STORAGE_TAR="$(dirname "$DUMP")/storage-$(basename "$DUMP" .sql.gz | sed 's/^db-//').tgz"

conferir_snapshot() {
  [ -f "$1" ] || return 0
  # O GNU tar pode aceitar um gzip de texto curto como se fosse um tar vazio.
  # Descompactar fora dele e listar o stdin faz o mesmo conteúdo ser recusado.
  # Drene o padding depois do fim do tar: sem isso o gunzip pode receber SIGPIPE
  # e o pipefail recusaria também um tar íntegro com blocos de preenchimento.
  if ! gzip -t "$1" 2>/dev/null || ! gunzip -c "$1" 2>/dev/null | (
    rc_tar=0
    tar tf - >/dev/null 2>&1 || rc_tar=$?
    cat >/dev/null || exit 1
    exit "$rc_tar"
  ); then
    die "O snapshot $1 está corrompido, incompleto ou não é um tar.gz válido: nada foi restaurado nem apagado. Recupere uma cópia íntegra do backup antes de tentar de novo."
  fi
}

if ! gzip -t "$DUMP" 2>/dev/null; then
  die "O dump $DUMP está corrompido ou incompleto: nada foi restaurado nem apagado. Recupere uma cópia íntegra do backup antes de tentar de novo."
fi
conferir_snapshot "$WAHA_TAR"
if [ "${SINGLE_SERVER:-0}" = "1" ]; then
  conferir_snapshot "$STORAGE_TAR"
fi

c_ylw "⚠ Isto vai restaurar o backup no banco em $NEXT_PUBLIC_SUPABASE_URL (só se ele estiver vazio)."
c_ylw "⚠ O dump do backup.sh sai SEM --clean: ele não restaura por cima de um banco que já tem o schema."
c_ylw "   Ele também traz auth, storage e extensões — os erros de \"already exists\" aparecem até em banco novo."

# #2120: checagem ANTES de pedir a confirmação. Se o banco já tem o schema,
# não adianta chamar o psql (o dump não tem --clean, então ele só gritaria),
# então paramos aqui com a mensagem certa. A contagem é medida em public — é
# onde o dump do backup.sh despeja as tabelas do produto. Os "already exists"
# de auth/storage e a extensão pg_net não entram nessa conta: são internas e
# existem até em banco recém-criado.
# A contagem NÃO pode comer o stdin: o `restore.sh` pede a confirmação logo
# abaixo, e quem chama alimenta tudo com printf 'RESTAURAR\n' | restore.sh.
# A contagem e o restore usam a MESMA conexão (url_do_restore → url_do_schema,
# #2381): a conta do dono, a mesma que a atualização usa — conferir com uma role
# e restaurar com outra mediria um banco que não é o do restore.
if tabela="$(pg_container -i postgres:17-alpine psql "$(url_do_restore)" \
      -tAc "select count(*) from pg_tables where schemaname='public'" \
      </dev/null 2>/dev/null)"; then
  # Falhar fechado também quando a conexão "deu certo" e a resposta não é um
  # número (vazio, aviso no stdout): sem saber a contagem, não restauramos.
  case "$tabela" in ''|*[!0-9]*)
    die "Não consegui conferir se o banco em $NEXT_PUBLIC_SUPABASE_URL está vazio (a contagem voltou [$tabela]): nada foi alterado." ;;
  esac
  if [ "$tabela" -gt 0 ]; then
    die "O banco em $NEXT_PUBLIC_SUPABASE_URL já tem as tabelas do sistema ($tabela em public): nada foi alterado. Este backup só volta num banco vazio — por exemplo, um projeto Supabase novo em que o instalador ainda não rodou. Veja \"Restaurar um backup\" em hostgator-setup-kit/README.md, ou peça ajuda."
  fi
else
  die "Não consegui conferir se o banco em $NEXT_PUBLIC_SUPABASE_URL está vazio: nada foi alterado."
fi

if [ -z "$ORIGEM" ]; then
  c_ylw "⚠ Sem BANCO_ANTERIOR: quem pediu para ser apagado (LGPD) DEPOIS deste backup volta com os dados."
  c_ylw "   Para o restore reaplicar esses apagamentos, rode de novo com BANCO_ANTERIOR apontando para o banco"
  c_ylw "   que este backup substitui (a connection string dele, ou um dump dele tirado agora pelo backup.sh)."
fi

read -r -p "Digite 'RESTAURAR' para confirmar: " a
[ "$a" = "RESTAURAR" ] || die "Cancelado."

# A lista de apagamentos sai do banco anterior ANTES de o backup entrar.
if [ -n "$ORIGEM" ]; then carregar_apagamentos "$ORIGEM"; fi

step "Restaurando $DUMP"
# Sem `-v ON_ERROR_STOP=1 --single-transaction` (medição do mantenedor em
# 03/10): com elas o restore falha também em banco VAZIO — Supabase novo,
# Postgres 17 puro e database nova deram rc=3 e 0 tabelas; sem elas, nos dois
# primeiros, o mesmo dump entrou com rc=0 e 110 tabelas. O dump traz auth, storage e
# extensões que já existem num Supabase novo, então o erro é normal ali. Quem
# segura o banco populado é a checagem de cima; aqui o psql avisa, segue e sai
# 0. Em falha fatal (conexão, disco) o banco pode ficar incompleto — sem a
# transação única não há rollback, por isso o aviso abaixo não promete mais
# que nada.
#
# #2381: psql SEM ON_ERROR_STOP sai rc=0 MESMO com erro, e foi isso que fez um
# dump que não restaurou NENHUMA linha terminar em "✓ banco restaurado" e
# exit 0 (2.887 linhas `permission denied`, single-server: a conexão era a do
# `postgres`, que não é dono de auth/storage/realtime). As flags continuam
# fora por medição; quem decide agora é o VEREDITO logo abaixo, sobre a saída
# INTEIRA do psql — capturada num log que segue aparecendo na tela (tee).
psql_log="$(mktemp "${TMPDIR:-/tmp}/restore-psql.XXXXXX")" \
  || die "Não consegui criar o arquivo temporário do log em ${TMPDIR:-/tmp} (disco cheio?): nada foi restaurado."
rc_restore=0
gunzip -c "$DUMP" | pg_container -i postgres:17-alpine psql "$(url_do_restore)" 2>&1 \
  | tee "$psql_log" || rc_restore=$?

if [ "$rc_restore" -ne 0 ]; then
  rm -f "$psql_log"
  die "Falha na restauração (psql saiu com $rc_restore) — o dump NÃO restaurou. Confira o log acima e o estado do banco antes de repetir."
fi

# ── O VEREDITO É A CONFERÊNCIA DO RESULTADO (#2381, reescrita de 16/10) ─────
#
# A lista de erros "tolerados" saiu daqui, e quem a derrubou foi a MEDIÇÃO: os
# erros inofensivos mudam com o papel e com a versão do Postgres. No mesmo
# restore que voltou com as 189 tabelas de public, o usuário em auth.users, a
# organização e a FK (medição do mantenedor de 07/10, em `supabase/postgres`
# 15.8 e 17.6, pela role supabase_admin), o psql imprime também
# `multiple primary keys for table ... are not allowed` e `duplicate key value
# violates unique constraint "schema_migrations_pkey"` — dois erros dos
# schemas internos que NÃO custam uma linha sequer de public, e que nenhuma
# lista de tolerados cobre. Com a lista decidindo, aquele restore que
# FUNCIONOU terminava em die (falso negativo).
#
# Quem decide agora é o RESULTADO: o que o dump DECLARA carregar (as contagens
# dos blocos COPY de public e de auth.users) contra o que o banco realmente
# tem ao fim do psql. O veredito só sai quando a conferência fecha, e o que não
# fechar aparece NOMEADO — (tabela, esperado, obtido) — no relatório abaixo.
#
# O caminho de erro do psql continua FALHANDO ALTO e antes de tudo isto: exit
# code ≠ 0 morre no `die` logo acima. O que mudou é só o caminho dos erros que
# o psql IMPRIME sem derrubar o exit code — eles continuam na tela (o `tee`),
# mas não decidem mais o veredito.
#
# Nada aqui depende de ferramenta que o kit não tenha: psql (o mesmo
# pg_container de sempre), awk/grep/sed e gunzip, os mesmos do backup.sh.
conf_dir="$(mktemp -d "${TMPDIR:-/tmp}/restore-conf.XXXXXX")" \
  || die "Não consegui criar o diretório temporário da conferência em ${TMPDIR:-/tmp} (disco cheio?): o dump pode ter entrado, mas NADA foi conferido."

# 1. O ESPERADO: as contagens que os blocos COPY do dump declaram. Só public e
#    auth.users entram: os outros schemas do dump (auth, storage, realtime,
#    vault) são internos do Supabase e já vêm prontos num banco novo — contar
#    linha deles mediria o Supabase, não o produto. O nome da tabela vem
#    entre aspas quando o identificador exige, e é desaspeado aqui.
if ! gunzip -c "$DUMP" 2>/dev/null | awk '
      !dentro && /^COPY / {
        resto = substr($0, 6)
        fim = index(resto, " (")
        nome = fim ? substr(resto, 1, fim - 1) : resto
        gsub(/"/, "", nome)
        dentro = 0
        if (nome ~ /^public\./ || nome == "auth.users") { alvo = nome; n = 0; dentro = 1 }
        next
      }
      dentro && /^\\\.$/ { printf "%s|%d\n", alvo, n; dentro = 0; next }
      dentro { n++ }
    ' > "$conf_dir/esperado"; then
  rm -rf "$conf_dir" "$psql_log"
  die "Não consegui ler o dump ($DUMP) para conferir o resultado: arquivo cortado ou corrompido. NADA foi considerado restaurado."
fi

# Dump sem nenhum COPY de public/auth.users não tem como ser conferido — e um
# backup sem as tabelas do produto não é um backup (o backup.sh despeja pela
# conexão de schema justamente para isso não acontecer). Falha FECHADO: na
# dúvida, não se anuncia ✓.
if [ ! -s "$conf_dir/esperado" ]; then
  rm -rf "$conf_dir" "$psql_log"
  die "O dump ($DUMP) não declara nenhum COPY de public nem de auth.users: não há o que conferir, e um backup sem as tabelas do produto não é um backup. NADA foi considerado restaurado."
fi

# 2. O QUE O BANCO TEM: as tabelas de public e auth que existem ao fim do
#    psql. É esta lista que diz o que FALTOU — uma tabela do dump que não
#    aparece aqui não voltou.
if ! pg_container postgres:17-alpine psql "$(url_do_restore)" -tA \
      -c "/*conf-tabelas*/ select n.nspname || '.' || c.relname from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname in ('public','auth') and c.relkind in ('r','p') order by 1" \
      </dev/null > "$conf_dir/existentes" 2>"$conf_dir/tabelas.err"; then
  cat "$conf_dir/tabelas.err" >&2 2>/dev/null || true
  rm -rf "$conf_dir" "$psql_log"
  die "Não consegui conferir o resultado: a consulta das tabelas do banco falhou. NADA foi considerado restaurado."
fi

# 3. As LINHAS de cada tabela que existe nos dois lados — uma única consulta
#    `union all`, montada aqui com o nome vindo do próprio banco (por isso
#    não há "relation does not exist" no meio, que abortaria a contagem
#    inteira). Identificadores vão entre aspas, para nome com maiúscula,
#    espaço ou hífen não virar outra tabela.
query_linhas="$(awk -F'|' -v aspa="$(printf '\047')" -v existentes_arq="$conf_dir/existentes" '
  FILENAME == existentes_arq { existe[$1] = 1; next }
  ($1 in existe) {
    ponto = index($1, ".")
    esquema = substr($1, 1, ponto - 1)
    tabela = substr($1, ponto + 1)
    gsub(/"/, "\"\"", esquema)
    gsub(/"/, "\"\"", tabela)
    printf "%sselect %s%s%s as t, count(*) as n from \"%s\".\"%s\"", \
      (montado++ ? " union all " : ""), aspa, $1, aspa, esquema, tabela
  }
' "$conf_dir/existentes" "$conf_dir/esperado")"

: > "$conf_dir/obtido"
if [ -n "$query_linhas" ]; then
  if ! pg_container postgres:17-alpine psql "$(url_do_restore)" -tA -F'|' \
        -c "/*conf-linhas*/ $query_linhas" </dev/null > "$conf_dir/obtido" 2>"$conf_dir/linhas.err"; then
    cat "$conf_dir/linhas.err" >&2 2>/dev/null || true
    rm -rf "$conf_dir" "$psql_log"
    die "Não consegui conferir o resultado: a contagem de linhas por tabela falhou. NADA foi considerado restaurado."
  fi
fi

# 4. A CONFERÊNCIA: tabela a tabela, esperado (COPY do dump) × obtido (banco).
#    FALTA = o dump declara a tabela e ela não está no banco; DIFERENTE =
#    está, com outra contagem. Os dois saem nomeados, com esperado e obtido.
relatorio="$(awk -F'|' -v esperado_arq="$conf_dir/esperado" '
  FILENAME == esperado_arq {
    if (!($1 in obtido))
      printf "    | FALTA %s (esperado %s linha(s), obtido: tabela ausente no banco)\n", $1, $2
    else if (obtido[$1] != $2)
      printf "    | DIFERENTE %s (esperado %s linha(s), obtido %s)\n", $1, $2, obtido[$1]
    next
  }
  { obtido[$1] = $2 }
' "$conf_dir/obtido" "$conf_dir/esperado")"

if [ -n "$relatorio" ]; then
  printf '%s\n' "$relatorio"
  # O motivo mais comum de a conferência não fechar é escrita recusada — e o
  # que se pode fazer com isso depende de ONDE o banco mora. Num Supabase
  # próprio (single-server) o dono dos schemas internos é a role
  # supabase_admin, e o kit tem essa credencial no `.env` do Supabase; num
  # Supabase GERENCIADO ela não existe para o operador, e pedir por ela é
  # pedir o que ele não tem.
  if grep -qiE 'permission denied|must be owner|is not the owner|no (pg_hba|password)|authentication failed' "$psql_log" 2>/dev/null; then
    if [ "${SINGLE_SERVER:-0}" = "1" ]; then
      c_ylw "    ⚠ O banco recusou escrita: no Supabase quem é dono de auth, storage e realtime é a role supabase_admin. Neste Supabase PRÓPRIO você tem essa credencial — declare SUPABASE_DB_ADMIN_URL no .env com a connection string do dono e rode de novo."
    else
      c_ylw "    ⚠ O banco recusou parte da escrita. Num Supabase GERENCIADO não existe — e não é preciso — uma conexão de supabase_admin: quem escreve é a role dona do projeto, a da senha de banco do painel, que é a mesma que já está em SUPABASE_DB_URL. Confira a senha do projeto e rode de novo; se o que faltou foi só o schema interno (auth/storage), o produto não depende dele para subir."
    fi
  fi
  qtd_fora="$(printf '%s\n' "$relatorio" | grep -c . || true)"
  rm -rf "$conf_dir"; rm -f "$psql_log"
  die "O dump NÃO restaurou: a conferência do resultado acusou $qtd_fora tabela(s) fora do que os COPY do dump declaram (acima). NADA foi considerado restaurado: o banco está incompleto, e repetir não conserta sozinho."
fi

# Passou: o psql pode ter IMPRESSO o que quiser (o dump sem --clean grita em
# banco novo, e o supabase_admin grita "multiple primary keys"), mas o que o
# dump declara está no banco, linha a linha. O número de erros vira aviso, não
# veredito.
erros_impressos="$(grep -cE '^(ERROR|FATAL|PANIC):' "$psql_log" 2>/dev/null || true)"
tabelas_conferidas="$(grep -c . "$conf_dir/esperado" || true)"
linhas_conferidas="$(awk -F'|' '{ t += $2 } END { printf "%d", t + 0 }' "$conf_dir/esperado")"
rm -rf "$conf_dir"; rm -f "$psql_log"
if [ "${erros_impressos:-0}" -gt 0 ]; then
  c_dim "  (o psql imprimiu $erros_impressos erro(s) acima — nenhum deles custou uma linha: quem decide o veredito é a conferência do resultado)"
fi
c_grn "✓ banco restaurado — $tabelas_conferidas tabela(s) de public/auth.users conferidas contra os COPY do dump ($linhas_conferidas linha(s))"
# Daqui em diante qualquer saída reaplica os apagamentos (ver ao_sair).
BANCO_RESTAURADO=1

# ── AS PERMISSÕES VOLTAM COM O BASELINE ─────────────────────────────────────
#
# O dump sai com `--no-privileges`: nenhum GRANT nem REVOKE viaja nele. Num
# Supabase, o default ACL de `public` concede tudo aos papéis do PostgREST a
# toda tabela e função criada, então o banco recém-restaurado nasce com as
# funções internas executáveis pela chave pública e sem as restrições de
# coluna e de auditoria. Quem guarda essas regras é o `baseline.sql` (os
# revokes de cada apêndice e a varredura de anon no fim), e ele é idempotente:
# reaplicá-lo aqui, pela MESMA conta do restore e da atualização, devolve as
# permissões sem tocar nos dados. É a mesma rotina do update.sh.
if [ -f "$PROJECT_DIR/supabase/baseline.sql" ]; then
  step "Reaplicando as permissões do banco (supabase/baseline.sql)"
  if reaplicar_baseline "$PROJECT_DIR/supabase/baseline.sql" "$PROJECT_DIR/.deskcomm-banco.log"; then
    c_grn "✓ permissões do banco reaplicadas"
  else
    c_ylw "⚠ O baseline não aplicou inteiro depois do restore (log: .deskcomm-banco.log):"
    listar_erros_do_banco "$BASELINE_INESPERADO" 20 "    "
    c_ylw "  Os dados voltaram, mas as permissões podem estar abertas. Antes de abrir o app,"
    c_ylw "  rode: bash hostgator-setup-kit/update.sh --force"
  fi
else
  c_ylw "⚠ Não achei supabase/baseline.sql nesta pasta: os dados voltaram, mas as permissões do banco"
  c_ylw "  não foram reaplicadas. Antes de abrir o app, rode: bash hostgator-setup-kit/update.sh --force"
fi

# Restaura o estado das sessões do WhatsApp (WAHA) se o snapshot emparelhado existir
if [ -f "$WAHA_TAR" ]; then
  step "Restaurando sessões do WhatsApp de $WAHA_TAR"
  vol="$(volume_waha_data)"
  WAHA_DIR="$(cd "$(dirname "$WAHA_TAR")" && pwd)"
  WAHA_FILE="$(basename "$WAHA_TAR")"
  docker run --rm -v "${vol}:/data" -v "${WAHA_DIR}:/in:ro" alpine:3.20 \
    sh -c "rm -rf /data/* && tar xzf /in/${WAHA_FILE} -C /data" \
    && c_grn "✓ sessões do WhatsApp restauradas" \
    || die "Falha ao restaurar sessões do WhatsApp. O banco JÁ foi restaurado; as sessões podem estar incompletas. Confira o volume antes de reiniciar o app — repetir este script não restaura por cima do banco."
fi

# Single-server: os anexos voltam junto com o banco (ver backup.sh).
if [ "${SINGLE_SERVER:-0}" = "1" ]; then
  if [ -f "$STORAGE_TAR" ]; then
    step "Restaurando os arquivos anexados de $STORAGE_TAR"
    docker run --rm -v "$(dir_do_supabase)/volumes/storage:/data" \
      -v "$(cd "$(dirname "$STORAGE_TAR")" && pwd):/in:ro" alpine:3.20 \
      sh -c "find /data -mindepth 1 -delete && tar xzf /in/$(basename "$STORAGE_TAR") -C /data" \
      && c_grn "✓ anexos restaurados" \
      || die "Falha ao restaurar os anexos. O banco JÁ foi restaurado; os anexos podem estar incompletos. Confira o Storage antes de reiniciar o app — repetir este script não restaura por cima do banco."
  else
    c_ylw "⚠ Não achei $(basename "$STORAGE_TAR") ao lado do dump: o banco voltou, os ANEXOS não."
  fi
fi

# Por último, depois dos anexos: a anonimização enfileira a remoção dos
# arquivos do titular, e o restore dos anexos logo acima os traria de volta
# por cima de uma remoção já feita.
if [ -n "$ORIGEM" ]; then
  reaplicar_apagamentos || { dica_de_reaplicar; exit 1; }
else
  c_ylw "⚠ Os apagamentos a pedido (LGPD) feitos depois deste backup NÃO foram reaplicados (sem BANCO_ANTERIOR)."
  dica_de_reaplicar
fi

c_ylw "Reinicie o app: docker compose $(dc_files) restart app"
