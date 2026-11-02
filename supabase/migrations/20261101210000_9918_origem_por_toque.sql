-- manifest: **Nautilus (Bloco 5.2 do pós-virada): origem por toque.** `contact_touches` guarda cada chegada do contato como uma linha (anúncio de WhatsApp, visita ao site, formulário, página de captura, link rastreável, Lead Ads, cadastro manual), com data, canal, plataforma, UTMs, campanha/conjunto/anúncio e todos os identificadores de clique. O primeiro e o último toque do contato são a primeira e a última linha por `ocorrido_em`. `crm_leads.toque_de_origem_id` guarda o toque que originou o negócio: o gatilho `trg_crm_leads_toque_de_origem` escolhe o último toque do contato na criação (quem volta por outra campanha abre o negócio novo com a origem nova), e `trg_contact_touches_origem_do_negocio` preenche o negócio criado nos 10 minutos anteriores ao toque quando o negócio nasceu primeiro. `chave` torna o registro idempotente por contato (reenvio do mesmo clique não duplica). Server-only: RLS sem policy, `service_role` com os quatro. LGPD: a virada de `is_anonymized` APAGA os toques do contato e também as linhas de clique de `google_ads_click_refs` e `meta_ads_click_refs` (furo do levantamento de 01/11/2026; o mesmo desenho da 0806). No `baseline.sql`, o bloco inteiro entra antes da VARREDURA anon (cria função). Idempotente.

create table if not exists public.contact_touches (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  contact_id uuid not null references public.contacts(id) on delete cascade,
  ocorrido_em timestamptz not null default now(),
  canal text not null,
  plataforma text,
  utm_source text,
  utm_medium text,
  utm_campaign text,
  utm_term text,
  utm_content text,
  utm_id text,
  campanha_id text,
  campanha_nome text,
  conjunto_id text,
  conjunto_nome text,
  anuncio_id text,
  anuncio_nome text,
  -- O clique principal (ctwa_clid, gclid, fbclid, ttclid...) e todos os
  -- identificadores que vieram junto, inclusive fbc/fbp/ttp do navegador.
  clique text,
  identificadores jsonb not null default '{}'::jsonb,
  pagina_de_entrada text,
  site_de_origem text,
  event_id text,
  -- De onde o registro veio no CRM: fonte de webhook, link rastreável, formulário da Meta.
  referencia text,
  chave text not null default gen_random_uuid()::text,
  created_at timestamptz not null default now(),
  constraint contact_touches_canal_check check (canal in (
    'anuncio_whatsapp', 'site', 'formulario', 'pagina_de_captura',
    'link_rastreavel', 'lead_ads', 'manual'
  )),
  constraint contact_touches_plataforma_check check (plataforma is null or plataforma in (
    'meta_ads', 'google_ads', 'tiktok_ads', 'microsoft_ads', 'linkedin_ads'
  )),
  constraint contact_touches_identificadores_objeto check (jsonb_typeof(identificadores) = 'object'),
  constraint contact_touches_chave_tamanho check (char_length(chave) between 1 and 300)
);

create unique index if not exists contact_touches_chave_uk
  on public.contact_touches (organization_id, contact_id, chave);
create index if not exists contact_touches_contato_idx
  on public.contact_touches (organization_id, contact_id, ocorrido_em desc);
create index if not exists contact_touches_org_idx
  on public.contact_touches (organization_id, ocorrido_em desc);

comment on table public.contact_touches is
  'Nautilus (9918): cada chegada do contato (toque), com canal, plataforma, UTMs, campanha e identificadores. Primeiro e último toque = menor e maior ocorrido_em. Server-only: RLS sem policies; a rota /api/v1/contacts/[id]/toques filtra a organização pela sessão.';

alter table public.contact_touches enable row level security;
revoke all on table public.contact_touches from anon, authenticated, service_role;
grant select, insert, update, delete on table public.contact_touches to service_role;

alter table public.crm_leads
  add column if not exists toque_de_origem_id uuid references public.contact_touches(id) on delete set null;

create index if not exists crm_leads_toque_de_origem_idx
  on public.crm_leads (toque_de_origem_id) where toque_de_origem_id is not null;

comment on column public.crm_leads.toque_de_origem_id is
  'Nautilus (9918): o toque que originou o negócio. Preenchido pelo gatilho na criação (último toque do contato) ou pelo toque que chega até 10 minutos depois.';

-- O negócio nasce com o último toque do contato.
create or replace function public.fn_crm_leads_toque_de_origem()
  returns trigger
  language plpgsql
  security definer
  set search_path to ''
as $$
begin
  if new.toque_de_origem_id is null and new.contact_id is not null then
    select t.id into new.toque_de_origem_id
      from public.contact_touches t
     where t.organization_id = new.organization_id
       and t.contact_id = new.contact_id
     order by t.ocorrido_em desc, t.created_at desc
     limit 1;
  end if;
  return new;
end$$;

revoke execute on function public.fn_crm_leads_toque_de_origem() from public, anon, authenticated;

drop trigger if exists trg_crm_leads_toque_de_origem on public.crm_leads;
create trigger trg_crm_leads_toque_de_origem
  before insert on public.crm_leads
  for each row execute function public.fn_crm_leads_toque_de_origem();

-- O toque que chega logo depois do negócio (o negócio nasceu primeiro) vira a origem dele.
create or replace function public.fn_contact_touches_origem_do_negocio()
  returns trigger
  language plpgsql
  security definer
  set search_path to ''
as $$
begin
  update public.crm_leads l
     set toque_de_origem_id = new.id
   where l.organization_id = new.organization_id
     and l.contact_id = new.contact_id
     and l.toque_de_origem_id is null
     and l.created_at >= now() - interval '10 minutes';
  return new;
end$$;

revoke execute on function public.fn_contact_touches_origem_do_negocio() from public, anon, authenticated;

drop trigger if exists trg_contact_touches_origem_do_negocio on public.contact_touches;
create trigger trg_contact_touches_origem_do_negocio
  after insert on public.contact_touches
  for each row execute function public.fn_contact_touches_origem_do_negocio();

-- LGPD: toques e cliques do contato somem na anonimização.
create or replace function public.fn_apaga_toques_e_cliques_de_contato_anonimizado()
  returns trigger
  language plpgsql
  security definer
  set search_path to ''
as $$
begin
  delete from public.contact_touches
   where organization_id = new.organization_id and contact_id = new.id;
  delete from public.google_ads_click_refs
   where organization_id = new.organization_id and contact_id = new.id;
  delete from public.meta_ads_click_refs
   where organization_id = new.organization_id and contact_id = new.id;
  return new;
end$$;

revoke execute on function public.fn_apaga_toques_e_cliques_de_contato_anonimizado() from public, anon, authenticated;

drop trigger if exists trg_contacts_anonimizado_apaga_toques_e_cliques on public.contacts;
create trigger trg_contacts_anonimizado_apaga_toques_e_cliques
  after update of is_anonymized on public.contacts
  for each row
  when (new.is_anonymized = true and coalesce(old.is_anonymized, false) = false)
  execute function public.fn_apaga_toques_e_cliques_de_contato_anonimizado();

notify pgrst, 'reload schema';
