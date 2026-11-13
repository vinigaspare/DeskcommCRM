# maestro/

Arquivos nossos por cima do DeskcommCRM. Tudo o que é customização fica nesta pasta, para o merge semanal do `upstream` não ter conflito.

| Arquivo | Para que serve |
|---|---|
| `subir.sh` | Instala e sobe o CRM num servidor que já tem Caddy do sistema nas portas 80/443. Faz o que o `hostgator-setup-kit/install.sh` faz, menos a parte do proxy |
| `compose.maestro.yml` | Ajuste do `docker-compose.prod.yml`: app só em `127.0.0.1:${MAESTRO_APP_PORT}` e Caddy do projeto desligado |
| `Caddyfile.host` | Trecho para o `/etc/caddy/Caddyfile` do servidor |

## Subir num servidor

1. Clonar o repositório na pasta do serviço (ex.: `/opt/stack/crm-teste`).
2. Criar `.env.maestro` com `DOMAIN`, `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `OWNER_EMAIL`, as imagens `APP_IMAGE`, `WORKER_IMAGE` e `SCHEDULER_IMAGE` e, se quiser, `APP_NAME` e `MAESTRO_APP_PORT`, todos entre aspas simples.
3. Criar `.env.segredos` com `SUPABASE_SERVICE_ROLE_KEY=` e `SUPABASE_DB_URL=` (connection string do Session pooler), um por linha, sem aspas. Permissão 600.
4. Rodar `bash maestro/subir.sh` como o usuário dono da pasta.
5. Colar o `Caddyfile.host` no Caddyfile do servidor e recarregar o Caddy, depois de o DNS do domínio apontar para o servidor.

O script é idempotente: roda de novo sem gerar segredos novos e sem reaplicar o schema.

As imagens são só as do fork e fixadas: `ghcr.io/vinigaspare/nautilus-app:<sha>`, de preferência com o digest que o resumo do workflow `maestro-imagens` mostra (`ghcr.io/vinigaspare/nautilus-app:<sha>@sha256:...`), ou o ID de uma imagem carregada por artefato (`sha256:...`). O mesmo vale para `nautilus-worker`, `nautilus-scheduler` e, com o perfil `telefonia`, `VOICE_AGENT_IMAGE` (`nautilus-voice-agent`). Sem a variável, com imagem do upstream ou com tag móvel (`latest`, `stable`, `main`), o script para antes de mexer no `.env`.

A telemetria nasce desligada: sem escolha, o script grava `SENTRY_DSN='off'` no `.env`, e o app não manda erro a Sentry nenhum. Para usar um Sentry próprio, ponha o DSN dele em `SENTRY_DSN` no `.env.maestro`; o valor do `.env` anterior também vale.

O cadastro nasce só por convite: o script grava `SIGNUP_MODE='so_convite'` no `.env` e a mesma escolha em `platform_settings`. Escolha já feita vale mais: `SIGNUP_MODE` no `.env.maestro` ou no `.env` anterior, e a linha do banco que a tela `/admin/cadastro` grava, que o script nunca sobrescreve.

## Comandos do dia a dia

```bash
docker compose -f docker-compose.prod.yml -f maestro/compose.maestro.yml --env-file .env ps
docker compose -f docker-compose.prod.yml -f maestro/compose.maestro.yml --env-file .env logs -f app
```

## Merge semanal do upstream (regra desde 31/10/2026)

A interface agora é do Nautilus. Na repaginação (plano no vault, "Nautilus CRM - Plano de Repaginação da Interface"), o merge semanal do DeskcommCRM passa a trazer só segurança, servidor e banco.

| Vem do upstream | Fica com o Nautilus em conflito |
|---|---|
| `supabase/migrations/`, `lib/` de servidor, `app/api/`, `worker/`, correções de segurança, dependências | `app/globals.css`, `app/interface-nova.css`, `components/ui/`, `components/shell/`, `components/inbox/`, `components/kanban/`, `lib/navigation/`, `app/app/**/page.tsx` e `_client.tsx` de tela já repaginada |

1. `git fetch upstream` e `git merge upstream/main` numa branch própria.
2. Conflito em arquivo da coluna da direita: manter o nosso (`git checkout --ours <arquivo>`) e reaplicar à mão só a correção de comportamento que vier junto, se houver.
3. Tela nova do upstream entra, mas só aparece na interface nova depois de repaginada.
4. Rodar `pnpm gov:verify` antes de juntar na `main`.

A interface nova liga por empresa com `organizations.settings.interface_nova = true` (`lib/nautilus/interface-nova.ts`). Sem a chave, a empresa vê a interface de hoje.
