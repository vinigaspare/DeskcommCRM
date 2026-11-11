-- manifest: Campanhas de ligação da IA (6.6, parte 2): a campanha (motivo, público, quantas ligações ao mesmo tempo, tentativas e intervalo) e um contato por negócio com a situação dele na rodada. Só servidor, como a recuperação de lead. Idempotente.
-- ---- campanhas de ligação da IA (migration 9963) ----
--
-- A campanha não disca nada sozinha: a rodada do cron `ligacao-ia` pede a
-- ligação de cada contato pela mesma fila da ligação da IA (regra de quem pode
-- receber ligação, horário da empresa, recusa de ligação, limite do dia) e
-- nunca deixa mais ligações em andamento que `simultaneas`. Quem não atendeu
-- volta para a fila depois de `intervalo_minutos`, até `tentativas_max`.
create table if not exists public.voice_call_campaigns (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  nome text not null check (char_length(nome) between 1 and 120),
  motivo text not null check (motivo in ('validar_numero', 'qualificar', 'retomar')),
  situacao text not null default 'rascunho'
    check (situacao in ('rascunho', 'rodando', 'pausada', 'concluida')),
  publico jsonb not null default '{}'::jsonb,
  simultaneas integer not null default 1 check (simultaneas between 1 and 10),
  tentativas_max integer not null default 3 check (tentativas_max between 1 and 5),
  intervalo_minutos integer not null default 120 check (intervalo_minutos between 15 and 2880),
  criada_por uuid,
  criada_em timestamptz not null default now(),
  atualizada_em timestamptz not null default now(),
  iniciada_em timestamptz,
  concluida_em timestamptz
);

comment on table public.voice_call_campaigns is
  'Nautilus (9963, 6.6 parte 2): campanha de ligação da IA. Só servidor; a rota filtra a organização.';

create index if not exists voice_call_campaigns_rodando
  on public.voice_call_campaigns (organization_id) where situacao = 'rodando';

create table if not exists public.voice_call_campaign_contacts (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  campanha_id uuid not null references public.voice_call_campaigns(id) on delete cascade,
  lead_id uuid not null references public.crm_leads(id) on delete cascade,
  contact_id uuid references public.contacts(id) on delete cascade,
  situacao text not null default 'pendente'
    check (situacao in ('pendente', 'em_ligacao', 'concluido', 'esgotado', 'recusado')),
  tentativas integer not null default 0 check (tentativas >= 0),
  proxima_em timestamptz not null default now(),
  ultima_ligacao_id uuid references public.voice_calls(id) on delete set null,
  resultado text,
  motivo_da_recusa text,
  atualizada_em timestamptz not null default now(),
  unique (campanha_id, lead_id)
);

comment on table public.voice_call_campaign_contacts is
  'Nautilus (9963, 6.6 parte 2): um negócio dentro de uma campanha de ligação da IA, com a situação na rodada. Só servidor.';

create index if not exists voice_call_campaign_contacts_da_rodada
  on public.voice_call_campaign_contacts (campanha_id, situacao, proxima_em)
  where situacao in ('pendente', 'em_ligacao');

alter table public.voice_call_campaigns enable row level security;
revoke all on table public.voice_call_campaigns from anon, authenticated, service_role;
grant select, insert, update, delete on table public.voice_call_campaigns to service_role;

alter table public.voice_call_campaign_contacts enable row level security;
revoke all on table public.voice_call_campaign_contacts from anon, authenticated, service_role;
grant select, insert, update, delete on table public.voice_call_campaign_contacts to service_role;

notify pgrst, 'reload schema';
