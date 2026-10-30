-- manifest: **Nautilus: chat da equipe.** Canais por empresa (`team_chat_channels`, ex.: geral, vendas) com mensagens e respostas em sequência (`team_chat_messages`: `resposta_a` nulo é mensagem do canal; preenchido, é resposta no fio daquela mensagem, sem fio dentro de fio), e o ponto de leitura de cada pessoa por canal (`team_chat_reads`), que dá a contagem de não lidas do menu. `mencionados` guarda os ids das pessoas citadas pelo autocompletar (`@[Nome](mencao:<id>)`), já conferidos contra os membros da empresa pela rota, e é o que acende o aviso de menção. Canal arquivado some da lista e não recebe mensagem, mas guarda o histórico. Server-only como `saved_views`: RLS ligada sem policy, `anon`/`authenticated` sem grant, `service_role` com os quatro; a rota `/api/v1/chat-da-equipe` filtra a organização pela sessão, então a Beta não lê canal da Alfa nem por id. Sem função nova, então o espelho no `baseline.sql` fica no fim. Idempotente.

create table if not exists public.team_chat_channels (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  nome text not null,
  descricao text,
  criado_por uuid references auth.users(id) on delete set null,
  arquivado_em timestamptz,
  arquivado_por uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint team_chat_channels_nome_formato
    check (nome = lower(nome) and nome !~ '\s' and char_length(nome) between 1 and 40),
  constraint team_chat_channels_descricao_tamanho
    check (descricao is null or char_length(descricao) <= 200)
);

-- O mesmo nome só pode existir uma vez entre os canais ativos da empresa.
create unique index if not exists team_chat_channels_nome_ativo_uk
  on public.team_chat_channels (organization_id, nome)
  where arquivado_em is null;

comment on table public.team_chat_channels is
  'Canais do chat da equipe (Nautilus), por empresa. Server-only: RLS sem policies; a rota /api/v1/chat-da-equipe filtra a organização pela sessão.';

alter table public.team_chat_channels enable row level security;
revoke all on table public.team_chat_channels from anon, authenticated, service_role;
grant select, insert, update, delete on table public.team_chat_channels to service_role;

drop trigger if exists trg_team_chat_channels_updated_at on public.team_chat_channels;
create trigger trg_team_chat_channels_updated_at
  before update on public.team_chat_channels
  for each row execute function public.fn_set_updated_at();

create table if not exists public.team_chat_messages (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  canal_id uuid not null references public.team_chat_channels(id) on delete cascade,
  -- Nulo: mensagem do canal. Preenchido: resposta no fio daquela mensagem.
  resposta_a uuid references public.team_chat_messages(id) on delete cascade,
  autor_id uuid references auth.users(id) on delete set null,
  autor_nome text,
  corpo text not null,
  mencionados uuid[] not null default '{}'::uuid[],
  created_at timestamptz not null default now(),
  constraint team_chat_messages_corpo_tamanho check (char_length(btrim(corpo)) between 1 and 4000),
  constraint team_chat_messages_mencionados_teto check (coalesce(array_length(mencionados, 1), 0) <= 50)
);

create index if not exists team_chat_messages_canal_idx
  on public.team_chat_messages (canal_id, created_at desc)
  where resposta_a is null;
create index if not exists team_chat_messages_fio_idx
  on public.team_chat_messages (resposta_a, created_at)
  where resposta_a is not null;
create index if not exists team_chat_messages_org_recentes_idx
  on public.team_chat_messages (organization_id, created_at desc);

comment on table public.team_chat_messages is
  'Mensagens do chat da equipe (Nautilus). resposta_a nulo = mensagem do canal; preenchido = resposta no fio. mencionados = ids conferidos pela rota. Server-only: RLS sem policies.';

alter table public.team_chat_messages enable row level security;
revoke all on table public.team_chat_messages from anon, authenticated, service_role;
grant select, insert, update, delete on table public.team_chat_messages to service_role;

create table if not exists public.team_chat_reads (
  organization_id uuid not null references public.organizations(id) on delete cascade,
  canal_id uuid not null references public.team_chat_channels(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  lido_ate timestamptz not null default now(),
  primary key (canal_id, user_id)
);

create index if not exists team_chat_reads_pessoa_idx
  on public.team_chat_reads (organization_id, user_id);

comment on table public.team_chat_reads is
  'Até onde cada pessoa leu cada canal do chat da equipe (Nautilus): base da contagem de não lidas do menu. Server-only: RLS sem policies.';

alter table public.team_chat_reads enable row level security;
revoke all on table public.team_chat_reads from anon, authenticated, service_role;
grant select, insert, update, delete on table public.team_chat_reads to service_role;
