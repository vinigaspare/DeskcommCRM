#!/usr/bin/env bash
# Sobe o CRM num servidor que já tem Caddy do sistema nas portas 80/443.
# Faz o mesmo que hostgator-setup-kit/install.sh (segredos, .env, baseline,
# primeiro dono, stack, cron do drain), menos a parte do proxy, que trava
# quando as portas são de um processo do host.
#
# Uso (na raiz do clone, como o usuário dono da pasta):
#   bash maestro/subir.sh
#
# Precisa de:
#   .env.segredos  SUPABASE_SERVICE_ROLE_KEY e SUPABASE_DB_URL (Session pooler);
#                  opcional ANTHROPIC_API_KEY, OPENAI_API_KEY ou OPENROUTER_API_KEY,
#                  que vira a chave de IA da plataforma (empresa sem chave própria usa esta)
#                  e opcional GOOGLE_CALENDAR_CLIENT_ID e GOOGLE_CALENDAR_CLIENT_SECRET (Google Agenda)
#   .env.maestro   DOMAIN, NEXT_PUBLIC_SUPABASE_URL, NEXT_PUBLIC_SUPABASE_ANON_KEY,
#                  OWNER_EMAIL, as imagens do fork fixadas (APP_IMAGE, WORKER_IMAGE,
#                  SCHEDULER_IMAGE e, com telefonia, VOICE_AGENT_IMAGE) e o que mais
#                  quiser fixar (APP_NAME, MAESTRO_APP_PORT, SENTRY_DSN...)
#
# Idempotente: segredos já gerados e o schema já aplicado são mantidos.
set -euo pipefail

PROJECT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$PROJECT_DIR"
COLOR=1; [ -t 1 ] || COLOR=0
export DESKCOMM_IDIOMA_CLI="${DESKCOMM_IDIOMA_CLI:-pt-BR}"
# shellcheck source=/dev/null
source hostgator-setup-kit/_common.sh

COMPOSE_ARGS=(-f docker-compose.prod.yml -f maestro/compose.maestro.yml --env-file .env)
dc() { docker compose "${COMPOSE_ARGS[@]}" "$@"; }

[ -f .env.segredos ] || die "falta .env.segredos (service_role e connection string do Supabase)"
[ -f .env.maestro ]  || die "falta .env.maestro (domínio, URL e anon key do Supabase, e-mail do dono)"

# ── 1. Carrega o que já existe: .env anterior, depois as fontes nossas ──────
# .env e .env.maestro saem com aspas simples (envq) e podem ser sourceados.
# .env.segredos vem cru do comando que o dono roda (a senha do banco pode ter
# $, & ou aspas), então é lido linha a linha, sem passar pelo shell.
set -a
[ -f .env ] && source .env
source .env.maestro
set +a
while IFS= read -r linha || [ -n "$linha" ]; do
  case "$linha" in
    SUPABASE_SERVICE_ROLE_KEY=*) SUPABASE_SERVICE_ROLE_KEY="${linha#*=}" ;;
    SUPABASE_DB_URL=*)           SUPABASE_DB_URL="${linha#*=}" ;;
    ANTHROPIC_API_KEY=*)         ANTHROPIC_API_KEY="${linha#*=}" ;;
    OPENAI_API_KEY=*)            OPENAI_API_KEY="${linha#*=}" ;;
    OPENROUTER_API_KEY=*)        OPENROUTER_API_KEY="${linha#*=}" ;;
    GOOGLE_CALENDAR_CLIENT_ID=*)     GOOGLE_CALENDAR_CLIENT_ID="${linha#*=}" ;;
    GOOGLE_CALENDAR_CLIENT_SECRET=*) GOOGLE_CALENDAR_CLIENT_SECRET="${linha#*=}" ;;
  esac
done < .env.segredos
export SUPABASE_SERVICE_ROLE_KEY SUPABASE_DB_URL

for v in DOMAIN NEXT_PUBLIC_SUPABASE_URL NEXT_PUBLIC_SUPABASE_ANON_KEY OWNER_EMAIL \
         SUPABASE_SERVICE_ROLE_KEY SUPABASE_DB_URL; do
  [ -n "${!v:-}" ] || die "falta $v"
done

# ── 2. Segredos (mesma lista do install.sh; só gera o que falta) ────────────
gen_hex() { openssl rand -hex 32; }
gen_b64() { openssl rand -base64 32; }
: "${INTERNAL_SECRET:=$(gen_hex)}"
: "${INTERNAL_CRON_SECRET:=$(gen_hex)}"
: "${NUVEMSHOP_OAUTH_ENCRYPTION_KEY:=$(gen_hex)}"
: "${CPF_ENCRYPTION_KEY:=$(gen_b64)}"
: "${AI_CRED_AES_KEY:=$(gen_b64)}"
: "${WAHA_BYO_ENCRYPTION_KEY:=$(gen_b64)}"
: "${IMPERSONATE_COOKIE_SECRET:=$(gen_hex)}"
: "${LGPD_SIGNING_KEY:=$(gen_hex)}"
: "${WAHA_HMAC_SECRET:=$(gen_hex)}"
: "${SRH_TOKEN:=$(gen_hex)}"
: "${WAHA_API_KEY:=$(gen_hex)}"
: "${WACALLS_ADMIN_USER:=deskcomm}"
: "${WACALLS_ADMIN_PASSWORD:=$(gen_hex)}"
: "${WACALLS_API_TOKEN:=$(gen_hex)}"
: "${OWNER_PASSWORD:=$(openssl rand -base64 18 | tr -d '/+=' | cut -c1-20)}"
WAHA_API_KEY_SHA512="$(printf '%s' "$WAHA_API_KEY" | openssl dgst -sha512 -hex | awk '{print $NF}')"

: "${APP_NAME:=CRM Teste}"
: "${APP_LOCALE:=pt-BR}"
: "${AI_PROVIDER:=anthropic}"
: "${MAESTRO_APP_PORT:=3100}"
# Imagens: SÓ as do fork, e fixadas. Sem pino não há padrão: cair nas do
# upstream (${IMG_NS}) subiria um código sem a interface Nautilus e sem os
# consertos que só existem aqui, e uma tag móvel com PULL_POLICY=missing fica
# presa no que a primeira subida baixou. Vale tag <sha curto>, digest
# (@sha256:..., o que o resumo do workflow maestro-imagens mostra) ou o ID de
# uma imagem carregada por artefato (sha256:...).
: "${NAUTILUS_IMG_NS:=ghcr.io/vinigaspare}"
[ "$NAUTILUS_IMG_NS" != "$IMG_NS" ] || die "NAUTILUS_IMG_NS aponta para as imagens do upstream ($IMG_NS)"
imagem_fixada() {  # imagem_fixada <variável> <nome no registro>
  local var="$1" base="${NAUTILUS_IMG_NS}/$2" v="${!1:-}" resto re
  [ -n "$v" ] || die "falta $var no .env.maestro (${base}:<sha> ou ${base}@sha256:...)"
  re='^sha256:[0-9a-f]{64}$'
  [[ "$v" =~ $re ]] && return 0
  resto="${v#"$base"}"
  [ "$resto" != "$v" ] || die "$var não é imagem do fork: $v (use ${base}:<sha> ou ${base}@sha256:...)"
  re='^(:([A-Za-z0-9_][A-Za-z0-9_.-]{0,127}))?(@sha256:[0-9a-f]{64})?$'
  { [ -n "$resto" ] && [[ "$resto" =~ $re ]]; } || die "$var sem tag ou digest reconhecível: $v"
  if [ -z "${BASH_REMATCH[3]}" ]; then
    case "${BASH_REMATCH[2]}" in
      latest|stable|main) die "$var usa a tag móvel :${BASH_REMATCH[2]} ($v); fixe o <sha> ou o digest" ;;
    esac
  fi
}
imagem_fixada APP_IMAGE nautilus-app
imagem_fixada WORKER_IMAGE nautilus-worker
imagem_fixada SCHEDULER_IMAGE nautilus-scheduler
# A do agente de voz só sobe com o perfil `telefonia`; quando vier, segue a
# mesma regra e vai para o .env (sem ela o compose cairia na do upstream).
[ -z "${VOICE_AGENT_IMAGE:-}" ] || imagem_fixada VOICE_AGENT_IMAGE nautilus-voice-agent
: "${WAHA_IMAGE:=devlikeapro/waha:latest-2026.7.2}"
# Cadastro: a instalação Maestro é privada (empresas nascem pela agência ou por
# convite), então ela nasce em "só convite". Uma escolha já feita vence: o
# SIGNUP_MODE do .env anterior ou do .env.maestro, e, no banco, a linha de
# platform_settings (passo 4b), que é o que a tela /admin/cadastro grava.
: "${SIGNUP_MODE:=so_convite}"
# Telemetria: sem escolha, desligada. Ausente, o app manda os erros ao Sentry
# do projeto upstream, e nenhum script consente por quem instalou (a mesma
# regra do install.sh do kit). Uma escolha já gravada vence: SENTRY_DSN no
# .env anterior ou no .env.maestro, inclusive vazio, que é escolher o upstream.
: "${SENTRY_DSN=off}"
# As funções do kit (cron do drain) leem estas do ambiente, não do .env.
export NEXT_PUBLIC_APP_URL="https://${DOMAIN}" INTERNAL_SECRET INTERNAL_CRON_SECRET

# ── 3. Escreve o .env (600) ─────────────────────────────────────────────────
envq() { printf "%s='%s'\n" "$1" "${2//\'/\'\\\'\'}"; }
umask 077
{
  printf '# Gerado por maestro/subir.sh. Segredos: não versionar.\n'
  envq NODE_ENV production
  envq DOMAIN "$DOMAIN"
  envq ACME_EMAIL "$OWNER_EMAIL"
  envq REVERSE_PROXY host
  envq MAESTRO_APP_PORT "$MAESTRO_APP_PORT"
  envq NEXT_PUBLIC_APP_URL "https://${DOMAIN}"
  envq NEXT_PUBLIC_ADMIN_URL "https://${DOMAIN}"
  envq NEXT_PUBLIC_SUPABASE_URL "$NEXT_PUBLIC_SUPABASE_URL"
  envq NEXT_PUBLIC_SUPABASE_ANON_KEY "$NEXT_PUBLIC_SUPABASE_ANON_KEY"
  envq SUPABASE_SERVICE_ROLE_KEY "$SUPABASE_SERVICE_ROLE_KEY"
  envq SUPABASE_DB_URL "$SUPABASE_DB_URL"
  envq SINGLE_SERVER 0
  envq APP_NAME "$APP_NAME"
  envq APP_LOCALE "$APP_LOCALE"
  envq DESKCOMM_IDIOMA_CLI "$DESKCOMM_IDIOMA_CLI"
  envq APP_LOGO_URL "${APP_LOGO_URL:-}"
  envq APP_ACCENT_HEX "${APP_ACCENT_HEX:-}"
  envq SUPPORT_EMAIL "${SUPPORT_EMAIL:-}"
  envq OWNER_EMAIL "$OWNER_EMAIL"
  envq OWNER_PASSWORD "$OWNER_PASSWORD"
  envq APP_IMAGE "$APP_IMAGE"
  envq WORKER_IMAGE "$WORKER_IMAGE"
  envq SCHEDULER_IMAGE "$SCHEDULER_IMAGE"
  [ -z "${VOICE_AGENT_IMAGE:-}" ] || envq VOICE_AGENT_IMAGE "$VOICE_AGENT_IMAGE"
  envq SENTRY_DSN "$SENTRY_DSN"
  envq APP_PULL_POLICY missing
  envq WORKER_PULL_POLICY missing
  envq SCHEDULER_PULL_POLICY missing
  envq COMPOSE_PROFILES ""
  envq SIGNUP_MODE "$SIGNUP_MODE"
  envq AI_PROVIDER "$AI_PROVIDER"
  envq ANTHROPIC_API_KEY "${ANTHROPIC_API_KEY:-}"
  envq OPENAI_API_KEY "${OPENAI_API_KEY:-}"
  envq OPENROUTER_API_KEY "${OPENROUTER_API_KEY:-}"
  envq GOOGLE_CALENDAR_CLIENT_ID "${GOOGLE_CALENDAR_CLIENT_ID:-}"
  envq GOOGLE_CALENDAR_CLIENT_SECRET "${GOOGLE_CALENDAR_CLIENT_SECRET:-}"
  envq AI_GATEWAY_API_KEY "${AI_GATEWAY_API_KEY:-}"
  envq INTERNAL_AGENT_RUN_STUB false
  envq INTERNAL_SECRET "$INTERNAL_SECRET"
  envq INTERNAL_CRON_SECRET "$INTERNAL_CRON_SECRET"
  envq NUVEMSHOP_ENABLED false
  envq NUVEMSHOP_OAUTH_ENCRYPTION_KEY "$NUVEMSHOP_OAUTH_ENCRYPTION_KEY"
  envq CPF_ENCRYPTION_KEY "$CPF_ENCRYPTION_KEY"
  envq AI_CRED_AES_KEY "$AI_CRED_AES_KEY"
  envq IMPERSONATE_COOKIE_SECRET "$IMPERSONATE_COOKIE_SECRET"
  envq LGPD_SIGNING_KEY "$LGPD_SIGNING_KEY"
  envq SRH_TOKEN "$SRH_TOKEN"
  envq UPSTASH_REDIS_REST_URL "http://srh:80"
  envq UPSTASH_REDIS_REST_TOKEN "$SRH_TOKEN"
  envq WAHA_IMAGE "$WAHA_IMAGE"
  envq WAHA_API_BASE_URL "http://waha:3000"
  envq WAHA_WEBHOOK_BASE_URL "http://app:3000"
  envq WAHA_API_KEY "$WAHA_API_KEY"
  envq WAHA_API_KEY_SHA512 "$WAHA_API_KEY_SHA512"
  envq WAHA_BYO_ENCRYPTION_KEY "$WAHA_BYO_ENCRYPTION_KEY"
  envq WAHA_HMAC_SECRET "$WAHA_HMAC_SECRET"
  envq WAHA_DEFAULT_ENGINE "${WAHA_DEFAULT_ENGINE:-NOWEB}"
  envq WAHA_WEBHOOK_REQUIRE_SIGNATURE "${WAHA_WEBHOOK_REQUIRE_SIGNATURE:-false}"
  envq WHATSAPP_RESTART_ALL_SESSIONS True
  envq WACALLS_ADMIN_USER "$WACALLS_ADMIN_USER"
  envq WACALLS_ADMIN_PASSWORD "$WACALLS_ADMIN_PASSWORD"
  envq WACALLS_API_TOKEN "$WACALLS_API_TOKEN"
  envq SHUTDOWN_GRACE_MS 30000
  envq WORKER_STOP_GRACE_PERIOD 40s
  envq SMTP_HOST "${SMTP_HOST:-}"
  envq SMTP_PORT "${SMTP_PORT:-587}"
  envq SMTP_SECURITY "${SMTP_SECURITY:-starttls}"
  envq SMTP_USERNAME "${SMTP_USERNAME:-}"
  envq SMTP_PASSWORD "${SMTP_PASSWORD:-}"
  envq SMTP_FROM_EMAIL "${SMTP_FROM_EMAIL:-}"
  envq SMTP_FROM_NAME "${SMTP_FROM_NAME:-}"
  envq RESEND_API_KEY "${RESEND_API_KEY:-}"
  envq RESEND_FROM_EMAIL "${RESEND_FROM_EMAIL:-}"
} > .env.tmp
mv .env.tmp .env
chmod 600 .env
c_grn "✓ .env escrito"

# ── 4. Extensões e schema (baseline) ────────────────────────────────────────
psql_run -c "create extension if not exists vector with schema public; create extension if not exists citext with schema public; create extension if not exists pg_trgm with schema public;" >/dev/null \
  && c_grn "✓ extensões habilitadas"
tem_schema="$(pg_container postgres:17-alpine psql "$(url_do_schema)" -tAc \
  "select 1 from information_schema.tables where table_schema='public' and table_name='organizations' limit 1" | tr -d '[:space:]' || true)"
if [ "$tem_schema" != "1" ]; then
  pg_container -i -v "$PROJECT_DIR/supabase/baseline.sql:/baseline.sql:ro" \
    postgres:17-alpine psql "$(url_do_schema)" -v ON_ERROR_STOP=1 -f /baseline.sql \
    > baseline-apply.log 2>&1 || { tail -5 baseline-apply.log; die "baseline falhou (log: baseline-apply.log)"; }
  c_grn "✓ schema aplicado"
else
  # Instalação existente: o baseline do upstream é idempotente e carrega no fim
  # o apêndice das migrations novas. Mesma rotina do update.sh do kit, que
  # ignora os erros esperados ("já existe") e só acusa o que não é esperado.
  if reaplicar_baseline "$PROJECT_DIR/supabase/baseline.sql" "$PROJECT_DIR/baseline-apply.log"; then
    c_grn "✓ schema atualizado (baseline reaplicado)"
  else
    c_ylw "⚠ erros inesperados ao reaplicar o baseline (log: baseline-apply.log):"
    listar_erros_do_banco "$BASELINE_INESPERADO" 20
    die "pare aqui e leia o log antes de subir a versão nova"
  fi
fi
n_tab="$(pg_container postgres:17-alpine psql "$(url_do_schema)" -tAc \
  "select count(*) from information_schema.tables where table_schema='public'" | tr -d '[:space:]')"
c_grn "✓ $n_tab tabelas no schema public"

# ── 4b. Modo de cadastro no banco: semeia, nunca sobrescreve ────────────────
# Sem linha em platform_settings o app usa o SIGNUP_MODE do .env, que acima já
# nasce "só convite". A linha deixa a escolha no banco, onde a tela a mostra e
# onde ela sobrevive a um .env refeito. `on conflict do nothing`: instalação
# que já tem a linha (qualquer escolha feita pela tela) fica como está.
case "$SIGNUP_MODE" in
  aberto|so_convite)
    pg_container postgres:17-alpine psql "$(url_do_schema)" -v ON_ERROR_STOP=1 -qtAc \
      "insert into public.platform_settings (id, signup_mode) values (1, '${SIGNUP_MODE}') on conflict (id) do nothing;" >/dev/null \
      && c_grn "✓ modo de cadastro: o que já estava escolhido, ou ${SIGNUP_MODE} para instalação nova" \
      || c_ylw "⚠ não consegui gravar o modo de cadastro no banco; vale o SIGNUP_MODE do .env (${SIGNUP_MODE})"
    ;;
  *) c_ylw "⚠ SIGNUP_MODE=${SIGNUP_MODE} não é aberto nem so_convite: não gravei no banco" ;;
esac

# Nautilus: empresa nova nasce com o Claude Haiku 5.5 como modelo padrão
# (forecast de custos, 29/10/2026); o Sonnet fica para plano mais caro, por
# empresa. O baseline do Deskcomm remarca o Sonnet 5 a cada reaplicação, por
# isso este passo roda depois dele, sempre. Só muda o catálogo: a empresa que
# já existe segue com o padrão que tem.
pg_container postgres:17-alpine psql "$(url_do_schema)" -v ON_ERROR_STOP=1 -qtAc \
  "update public.ai_models set is_default_for_provider = false where provider = 'anthropic' and is_default_for_provider and model_id <> 'claude-haiku-5-5';
   update public.ai_models set is_default_for_provider = true where provider = 'anthropic' and model_id = 'claude-haiku-5-5' and deprecated_at is null;" >/dev/null \
  && c_grn "✓ modelo padrão de empresa nova: claude-haiku-5-5" \
  || c_ylw "⚠ não consegui marcar o Haiku como padrão de empresa nova"

# ── 5. Primeiro dono e organização dele (mesma SQL do install.sh) ──────────
curl -fsS -X POST "${NEXT_PUBLIC_SUPABASE_URL}/auth/v1/admin/users" \
  -H "apikey: ${SUPABASE_SERVICE_ROLE_KEY}" -H "Authorization: Bearer ${SUPABASE_SERVICE_ROLE_KEY}" \
  -H "Content-Type: application/json" \
  -d "{\"email\":\"${OWNER_EMAIL}\",\"password\":\"${OWNER_PASSWORD}\",\"email_confirm\":true,\"user_metadata\":{\"locale\":\"${APP_LOCALE}\"}}" \
  >/dev/null 2>&1 || true
psql_run >/dev/null <<SQL
do \$\$
declare v_org uuid; v_uid uuid;
begin
  select id into v_uid from auth.users where email = '${OWNER_EMAIL}';
  if v_uid is null then raise exception 'dono não encontrado no auth.users'; end if;
  -- A empresa inicial só nasce na PRIMEIRA instalação. Procurar pelo slug
  -- 'minha-empresa' não basta: renomeada pela tela, a re-execução não a acha e
  -- criava outra (aconteceu em 28/10/2026). O dono já ter qualquer empresa é o
  -- sinal de que a instalação existe.
  if not exists (select 1 from public.user_organizations where user_id=v_uid and revoked_at is null) then
    insert into public.organizations (slug, display_name, legal_name, locale, created_by)
    values ('minha-empresa','Minha Empresa','Minha Empresa','${APP_LOCALE}', v_uid)
    returning id into v_org;
    insert into public.user_organizations (user_id, organization_id, role, accepted_at)
    values (v_uid, v_org, 'admin', now());
  end if;
  if not exists (select 1 from public.platform_admins where user_id=v_uid and revoked_at is null) then
    insert into public.platform_admins (user_id, granted_by, scope, mfa_required, reason)
    values (v_uid, v_uid, 'full', false, 'Bootstrap inicial (maestro/subir.sh)');
  end if;
end \$\$;
SQL
c_grn "✓ dono criado e promovido a super-admin"

# ── 6. Sobe a stack ─────────────────────────────────────────────────────────
dc pull --quiet --ignore-pull-failures || true
dc up -d
c_dim "• aguardando o app ficar saudável"
for _ in $(seq 1 60); do
  estado="$(docker inspect --format '{{.State.Health.Status}}' "$(dc ps -q app)" 2>/dev/null || true)"
  [ "$estado" = healthy ] && break
  sleep 5
done
[ "${estado:-}" = healthy ] || { dc ps; die "app não ficou saudável em 5 minutos (dc logs app)"; }
c_grn "✓ app saudável em 127.0.0.1:${MAESTRO_APP_PORT}"

# ── 7. Chaves de cifra no banco e cron do drain de eventos ─────────────────
ensure_encryption_key .env
marcar_segredo_do_cron_como_novo
setup_event_log_drain_cron

# Google Agenda: o scheduler do kit manda a marcação ao Google a cada 5 minutos,
# e o link do Meet só nasce depois desse envio. Cliente que pede o link logo
# depois de marcar esperava até 5 minutos e o sentimento lia a cobrança como
# irritação (29/10/2026). O cron do host roda o mesmo envio a cada minuto; o
# envio reivindica cada compromisso, então rodar junto com o scheduler não duplica.
url_push="${NEXT_PUBLIC_APP_URL}/api/v1/cron/agenda-google-push"
linha_push="* * * * * curl -fsS -H @\"${PWD}/.env.cron-drain\" \"${url_push}\" >/dev/null 2>&1 # maestro:${PWD}:google-push"
if ! crontab -l 2>/dev/null | grep -qF -e "$url_push"; then
  { crontab -l 2>/dev/null || true; printf '%s\n' "$linha_push"; } | crontab -
fi
c_grn "✓ envio ao Google Agenda a cada minuto (link do Meet sai em até 1 minuto)"

# ── 8. WhatsApp depois da subida: só confere, nunca reinicia ───────────────
# Recriar app e worker não mexe nas sessões do WAHA (nenhuma rotina automática
# chama stop/start). Quem reinicia é o botão Reconectar, e um relogin seguido
# de envio para contato novo já levou o WhatsApp a desvincular o aparelho
# (trava antispam "reachout timelock", 28/10/2026). Por isso aqui só se lê.
sessoes="$(dc exec -T app sh -c "wget -qO- --header=\"X-Api-Key: ${WAHA_API_KEY}\" 'http://waha:3000/api/sessions?all=true'" 2>/dev/null || true)"
if [ -n "$sessoes" ]; then
  printf '%s' "$sessoes" | python3 -c '
import sys, json
for s in json.load(sys.stdin):
    print(("✓" if s.get("status") == "WORKING" else "⚠"), "WhatsApp", s.get("name"), s.get("status"))
' || c_ylw "⚠ não consegui ler as sessões do WAHA"
else
  c_ylw "⚠ não consegui ler as sessões do WAHA"
fi

c_grn "✓ pronto: https://${DOMAIN} (a senha do dono está no OWNER_PASSWORD do .env)"
