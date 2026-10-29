-- manifest: **Nautilus: visões salvas por pessoa.** Tabela `saved_views`: cada pessoa guarda, por empresa, combinações de filtro com nome ("Minhas não lidas do número 2", "Funil · etiqueta VIP abertos") e volta a elas num clique. `tela` diz onde vale (`inbox` ou `funil`); `filtros` é o estado de filtro daquela tela, e quem lê é a própria tela, que valida cada campo antes de aplicar (Inbox por `filtrosDaInboxSalvos`, funil pelo mesmo `filtersFromParams` dos links). Nome único por pessoa e tela, sem diferenciar maiúscula. Server-only como `scheduled_messages`: RLS ligada sem policy, só `service_role` com grant; a rota `/api/v1/visoes-salvas` filtra organização E pessoa pela sessão, então ninguém lê a visão do colega. Sem função nova, então o espelho no `baseline.sql` fica no fim. Idempotente.

create table if not exists public.saved_views (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  tela text not null,
  nome text not null,
  filtros jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint saved_views_tela_conhecida check (tela in ('inbox', 'funil')),
  constraint saved_views_nome_tamanho check (char_length(btrim(nome)) between 1 and 60),
  constraint saved_views_filtros_objeto check (jsonb_typeof(filtros) = 'object'),
  constraint saved_views_filtros_tamanho check (octet_length(filtros::text) <= 4000)
);

create unique index if not exists saved_views_nome_por_pessoa_uk
  on public.saved_views (organization_id, user_id, tela, lower(btrim(nome)));

comment on table public.saved_views is
  'Visões salvas por pessoa (Nautilus): combinação de filtros com nome, por tela (inbox, funil). Server-only: RLS sem policies; a rota /api/v1/visoes-salvas filtra organização e pessoa pela sessão.';

alter table public.saved_views enable row level security;
revoke all on table public.saved_views from anon, authenticated, service_role;
grant select, insert, update, delete on table public.saved_views to service_role;

drop trigger if exists trg_saved_views_updated_at on public.saved_views;
create trigger trg_saved_views_updated_at
  before update on public.saved_views
  for each row execute function public.fn_set_updated_at();
