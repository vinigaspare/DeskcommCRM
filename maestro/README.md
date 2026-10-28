# maestro/

Arquivos nossos por cima do DeskcommCRM. Tudo o que é customização fica nesta pasta, para o merge semanal do `upstream` não ter conflito.

| Arquivo | Para que serve |
|---|---|
| `subir.sh` | Instala e sobe o CRM num servidor que já tem Caddy do sistema nas portas 80/443. Faz o que o `hostgator-setup-kit/install.sh` faz, menos a parte do proxy |
| `compose.maestro.yml` | Ajuste do `docker-compose.prod.yml`: app só em `127.0.0.1:${MAESTRO_APP_PORT}` e Caddy do projeto desligado |
| `Caddyfile.host` | Trecho para o `/etc/caddy/Caddyfile` do servidor |

## Subir num servidor

1. Clonar o repositório na pasta do serviço (ex.: `/opt/stack/crm-teste`).
2. Criar `.env.maestro` com `DOMAIN`, `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `OWNER_EMAIL` e, se quiser, `APP_NAME` e `MAESTRO_APP_PORT`, todos entre aspas simples.
3. Criar `.env.segredos` com `SUPABASE_SERVICE_ROLE_KEY=` e `SUPABASE_DB_URL=` (connection string do Session pooler), um por linha, sem aspas. Permissão 600.
4. Rodar `bash maestro/subir.sh` como o usuário dono da pasta.
5. Colar o `Caddyfile.host` no Caddyfile do servidor e recarregar o Caddy, depois de o DNS do domínio apontar para o servidor.

O script é idempotente: roda de novo sem gerar segredos novos e sem reaplicar o schema.

## Comandos do dia a dia

```bash
docker compose -f docker-compose.prod.yml -f maestro/compose.maestro.yml --env-file .env ps
docker compose -f docker-compose.prod.yml -f maestro/compose.maestro.yml --env-file .env logs -f app
```
