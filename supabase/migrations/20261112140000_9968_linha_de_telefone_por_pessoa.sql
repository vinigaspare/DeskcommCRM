-- manifest: Ligar pelo CRM: cada pessoa guarda a própria linha da API4COM (token cifrado, ramal e titular) em voice_user_lines, só do servidor, e o índice das ligações feitas por pessoa que ainda não fecharam. É a Fase 2 do plano de paridade com a 3C no modo clique para ligar. Idempotente.
-- ---- linha de telefone de cada pessoa, para ligar pelo CRM (migration 9968) ----
--
-- Fase 2 do plano de paridade com a 3C, no modo em que a pessoa clica para
-- ligar. Cada pessoa cola o próprio token da API4COM; o CRM pede a ligação com
-- ele (`POST /calls`), o Webphone da API4COM atende a perna do ramal e só então
-- a API4COM liga para o cliente. O token não expira e liga em nome da pessoa:
-- fica cifrado (contexto `voice_user_lines.token`, amarrado ao `id`) e nunca
-- sai do servidor. Só servidor, como as campanhas de ligação.
create table if not exists public.voice_user_lines (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  provider text not null default 'api4com' check (provider in ('api4com')),
  token_encrypted bytea not null,
  token_iv bytea not null,
  token_tag bytea not null,
  token_last4 text not null check (char_length(token_last4) <= 8),
  ramal text not null check (char_length(ramal) between 1 and 32),
  dominio text check (dominio is null or char_length(dominio) <= 255),
  titular text check (titular is null or char_length(titular) <= 200),
  integracao_id bigint,
  situacao text not null default 'ativa' check (situacao in ('ativa', 'token_invalido')),
  verificada_em timestamptz not null default now(),
  criada_em timestamptz not null default now(),
  atualizada_em timestamptz not null default now(),
  unique (organization_id, user_id, provider)
);

comment on table public.voice_user_lines is
  'Nautilus (9968): a linha de telefone de uma pessoa para ligar pelo CRM (token da API4COM cifrado e o ramal dela). Só servidor; a rota filtra organização e pessoa.';

alter table public.voice_user_lines enable row level security;
revoke all on table public.voice_user_lines from anon, authenticated, service_role;
grant select, insert, update, delete on table public.voice_user_lines to service_role;

-- A ligação que a pessoa faz pela linha é achada pela dona e pela situação na
-- rodada que fecha o registro sem o aviso da API4COM.
create index if not exists idx_voice_calls_humana_aberta
  on public.voice_calls (organization_id, owner_user_id, created_at)
  where handled_by = 'human' and provider = 'sip' and status <> 'ended';

notify pgrst, 'reload schema';
