-- manifest: Nautilus: `api_tokens` perde o `GRANT ALL` a `anon` que veio do dump. A RLS já barrava as linhas, mas a tabela guarda o hash de todo token e quem não está logado não tem motivo para alcançá-la nem como privilégio. `authenticated` continua, porque a tela de Tokens de API (`app/api/v1/settings/api-tokens`) lê e escreve com o cliente da sessão, sob a policy de admin. Idempotente.

revoke all on table public.api_tokens from anon;
