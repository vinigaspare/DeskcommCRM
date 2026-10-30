-- manifest: **Nautilus: o chat do site.** Canal novo `site`: o visitante preenche nome e WhatsApp num widget no site da empresa e conversa pela mesma Inbox. `channel_sessions_provider_check` e `conversations_channel_check` ganham `site`; `channel_sessions_provider_ref_check` ganha o ramo `site` sem coluna de endereço (o widget endereça pela chave pública `webhook_path_token`, que toda sessão já tem). Tabela `site_chat_visitors`: o elo entre o navegador do visitante e a conversa, pelo HASH de um segredo que só o navegador guarda; a rota pública `/api/v1/webhooks/site/[chave]` exige esse segredo para ler e escrever na conversa. Server-only: RLS ligada sem policy, só `service_role`. No `baseline.sql` as três CHECKs mudam NO BLOCO ÚNICO de cada uma (regra "uma constraint, um bloco") e só a tabela vai para o fim. Idempotente.

alter table public.channel_sessions
  drop constraint if exists channel_sessions_provider_check;
alter table public.channel_sessions
  add constraint channel_sessions_provider_check
  check (provider = any (array['waha'::text, 'meta_cloud'::text, 'zernio'::text, 'wacalls'::text, 'zernio_social'::text, 'datafy'::text, 'site'::text]));

alter table public.channel_sessions
  drop constraint if exists channel_sessions_provider_ref_check;
alter table public.channel_sessions
  add constraint channel_sessions_provider_ref_check check (
    (provider = 'waha'       and waha_session_name    is not null) or
    (provider = 'meta_cloud' and meta_phone_number_id is not null) or
    (provider in ('zernio', 'zernio_social') and zernio_account_id is not null) or
    (provider = 'wacalls'    and wacalls_session_id    is not null) or
    (provider = 'datafy'     and datafy_phone_number_id is not null) or
    (provider = 'site')
  );

alter table public.conversations drop constraint if exists conversations_channel_check;
alter table public.conversations add constraint conversations_channel_check
  check (channel in ('whatsapp', 'instagram', 'facebook', 'site'));

create table if not exists public.site_chat_visitors (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  channel_session_id uuid not null references public.channel_sessions(id) on delete cascade,
  contact_id uuid not null references public.contacts(id) on delete cascade,
  conversation_id uuid not null references public.conversations(id) on delete cascade,
  -- sha256 do segredo do navegador. O segredo em si nunca é gravado.
  token_hash text not null,
  created_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now()
);

create unique index if not exists site_chat_visitors_token_uk
  on public.site_chat_visitors (token_hash);
create index if not exists site_chat_visitors_conversa_idx
  on public.site_chat_visitors (organization_id, conversation_id);

comment on table public.site_chat_visitors is
  'Chat do site (Nautilus): o navegador do visitante ligado à conversa pelo hash de um segredo que só ele guarda. Server-only: RLS sem policies; a rota pública /api/v1/webhooks/site/[chave] confere o segredo.';

alter table public.site_chat_visitors enable row level security;
revoke all on table public.site_chat_visitors from anon, authenticated, service_role;
grant select, insert, update, delete on table public.site_chat_visitors to service_role;
