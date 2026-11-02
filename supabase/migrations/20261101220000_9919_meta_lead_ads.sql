-- manifest: **Nautilus (Bloco 5.3 do pós-virada): Meta Lead Ads.** `webhook_sources.meta_page_id` liga uma fonte de captação a uma página do Facebook: o formulário instantâneo dessa página (webhook `leadgen` do app da Meta da instalação, rota `/api/v1/webhooks/meta-lead-ads`) entra pela mesma captação dos outros formulários, com o funil, a etapa e as opções da fonte. Uma página aponta para uma fonte só (índice único parcial). A leitura do lead na Meta usa a conexão da Meta que a empresa já tem em `ad_platform_connections`. Idempotente.

alter table public.webhook_sources
  add column if not exists meta_page_id text;

alter table public.webhook_sources
  drop constraint if exists webhook_sources_meta_page_id_formato;
alter table public.webhook_sources
  add constraint webhook_sources_meta_page_id_formato
  check (meta_page_id is null or meta_page_id ~ '^[0-9]{5,30}$');

create unique index if not exists webhook_sources_meta_page_id_uk
  on public.webhook_sources (meta_page_id)
  where meta_page_id is not null;

comment on column public.webhook_sources.meta_page_id is
  'Nautilus (9919): página do Facebook cujos formulários instantâneos (Lead Ads) entram por esta fonte. Uma página, uma fonte.';

notify pgrst, 'reload schema';
