-- manifest: **Nautilus: o Instagram por conexão direta.** A empresa entra com a conta profissional pelo login do Instagram (sem página do Facebook) e o CRM fala com a Meta sem intermediário: o Direct vira conversa na Inbox e a resposta sai pela Inbox. `channel_sessions` ganha `instagram_account_id` (o id da conta profissional, o mesmo que chega no webhook; é o `sessionRef` do canal), `instagram_token_encrypted` (o token de 60 dias cifrado por `fn_encrypt_oauth`, a mesma cifra das outras credenciais de canal), `instagram_token_expira_em` e `instagram_token_renovado_em` (a renovação reserva a linha por esta coluna: duas renovações seguidas derrubam a sessão inteira da conta na Meta). Uma conta só fica ligada a uma empresa por vez (índice único parcial). `channel_sessions_provider_check` ganha `instagram`; `channel_sessions_provider_ref_check` ganha o ramo `instagram` com `instagram_account_id` obrigatório. `conversations_channel_check` já aceita `instagram` desde a 0368. No `baseline.sql`, as colunas entram junto das outras colunas de provider e os dois CHECKs mudam no bloco único de cada um. Idempotente.

alter table public.channel_sessions
  add column if not exists instagram_account_id text,
  add column if not exists instagram_token_encrypted bytea,
  add column if not exists instagram_token_expira_em timestamptz,
  add column if not exists instagram_token_renovado_em timestamptz;

alter table public.channel_sessions
  drop constraint if exists channel_sessions_provider_check;
alter table public.channel_sessions
  add constraint channel_sessions_provider_check
  check (provider = any (array['waha'::text, 'meta_cloud'::text, 'zernio'::text, 'wacalls'::text, 'zernio_social'::text, 'datafy'::text, 'site'::text, 'email'::text, 'instagram'::text]));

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
    (provider = 'email'      and email_address         is not null) or
    (provider = 'instagram'  and instagram_account_id  is not null)
  );

create unique index if not exists channel_sessions_instagram_conta_ativa
  on public.channel_sessions (instagram_account_id)
  where provider = 'instagram' and archived_at is null;

comment on column public.channel_sessions.instagram_account_id is
  'Id da conta profissional do Instagram (user_id do login do Instagram), o mesmo de entry.id no webhook. Espelhado em lib/channels/session-ref.ts.';
