-- manifest: **Nautilus: a central de ajuda que alimenta a IA.** Tabela `help_articles`: artigos da empresa com título, categoria, texto e `publicado`. O publicado aparece na página pública `/ajuda/<slug da organização>` e entra na base de conhecimento da IA pela fonte `central_de_ajuda`, da organização inteira (`agent_id` nulo, como o catálogo), criada sozinha no primeiro artigo e reindexada a cada artigo salvo, publicado ou apagado (`knowledge_source.updated`, `workers/rag-indexer.ts`). Rascunho não sai em lugar nenhum. `slug` único por organização. Server-only: RLS ligada sem policy, só `service_role` com grant; a edição passa pelas rotas `/api/v1/central-de-ajuda/artigos`, que filtram a organização pela sessão, e a página pública lê só o publicado da organização do endereço. Sem função nova, então o espelho no `baseline.sql` fica no fim. Idempotente.

create table if not exists public.help_articles (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  titulo text not null,
  slug text not null,
  categoria text not null default 'Geral',
  corpo text not null default '',
  publicado boolean not null default false,
  publicado_em timestamptz,
  created_by uuid references auth.users(id) on delete set null,
  updated_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint help_articles_titulo_tamanho check (char_length(btrim(titulo)) between 1 and 140),
  constraint help_articles_slug_formato check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$' and char_length(slug) <= 100),
  constraint help_articles_categoria_tamanho check (char_length(btrim(categoria)) between 1 and 60),
  constraint help_articles_corpo_tamanho check (char_length(corpo) <= 20000)
);

create unique index if not exists help_articles_slug_por_organizacao_uk
  on public.help_articles (organization_id, slug);
create index if not exists help_articles_publicados_idx
  on public.help_articles (organization_id, categoria, titulo)
  where publicado;

comment on table public.help_articles is
  'Central de ajuda (Nautilus): artigos da empresa. Publicado = página pública /ajuda/<slug da organização> e fonte central_de_ajuda da base de conhecimento da IA. Server-only: RLS sem policies; edição pelas rotas /api/v1/central-de-ajuda/artigos.';

alter table public.help_articles enable row level security;
revoke all on table public.help_articles from anon, authenticated, service_role;
grant select, insert, update, delete on table public.help_articles to service_role;

drop trigger if exists trg_help_articles_updated_at on public.help_articles;
create trigger trg_help_articles_updated_at
  before update on public.help_articles
  for each row execute function public.fn_set_updated_at();
