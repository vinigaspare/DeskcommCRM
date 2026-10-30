-- manifest: **Nautilus: o e-mail como canal.** A empresa conecta a PRÓPRIA caixa (Gmail, Outlook, Zoho, Hostinger) por IMAP e SMTP com senha de app: a rodada `cron/email-inbound` lê o que chega e a resposta sai pela mesma caixa, no mesmo fio. `channel_sessions` ganha `email_address` (o endereço da caixa, que é o `sessionRef` do canal) e `email_password_encrypted` (a senha de app cifrada por `fn_encrypt_oauth`, a mesma cifra das outras credenciais de canal); servidores e o ponteiro de leitura (`ultima_uid`) ficam em `metadata.email`. `channel_sessions_provider_check` e `conversations_channel_check` ganham `email`; `channel_sessions_provider_ref_check` ganha o ramo `email` com `email_address` obrigatório. No `baseline.sql`, as colunas entram junto das outras colunas de provider e os três CHECKs mudam no bloco único de cada um. Idempotente.

alter table public.channel_sessions
  add column if not exists email_address text,
  add column if not exists email_password_encrypted bytea;

alter table public.channel_sessions
  drop constraint if exists channel_sessions_provider_check;
alter table public.channel_sessions
  add constraint channel_sessions_provider_check
  check (provider = any (array['waha'::text, 'meta_cloud'::text, 'zernio'::text, 'wacalls'::text, 'zernio_social'::text, 'datafy'::text, 'site'::text, 'email'::text]));

alter table public.channel_sessions
  drop constraint if exists channel_sessions_provider_ref_check;
alter table public.channel_sessions
  add constraint channel_sessions_provider_ref_check check (
    (provider = 'waha'       and waha_session_name    is not null) or
    (provider = 'meta_cloud' and meta_phone_number_id is not null) or
    (provider in ('zernio', 'zernio_social') and zernio_account_id is not null) or
    (provider = 'wacalls'    and wacalls_session_id    is not null) or
    (provider = 'datafy'     and datafy_phone_number_id is not null) or
    (provider = 'site') or
    (provider = 'email'      and email_address         is not null)
  );

alter table public.conversations drop constraint if exists conversations_channel_check;
alter table public.conversations add constraint conversations_channel_check
  check (channel in ('whatsapp', 'instagram', 'facebook', 'site', 'email'));
