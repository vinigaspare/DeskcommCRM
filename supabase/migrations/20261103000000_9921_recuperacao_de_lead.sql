-- manifest: **Nautilus (6.3 do pós-virada): recuperação de lead.** `lead_recoveries` é a agenda de um negócio perdido: o passo, a data do próximo toque e a situação (`ativa`, `respondida`, `encerrada`, `parada`). Nasce do evento `lead.lost` quando a empresa liga a recuperação; o cron `recuperacao-de-lead` faz cada toque com o canal escolhido na hora pela P7 (WhatsApp só para quem já conversou, e-mail com descadastro, tarefa de ligação). Uma ativa por negócio. Tabela só de servidor, sem função nova. Idempotente.

create table if not exists public.lead_recoveries (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  lead_id uuid not null references public.crm_leads(id) on delete cascade,
  contact_id uuid references public.contacts(id) on delete cascade,
  perdido_em timestamptz not null,
  passo integer not null default 0 check (passo >= 0),
  proximo_em timestamptz not null,
  situacao text not null default 'ativa'
    check (situacao in ('ativa', 'respondida', 'encerrada', 'parada')),
  motivo_do_fim text,
  ultimo_toque_em timestamptz,
  ultimo_canal text check (ultimo_canal is null or ultimo_canal in ('whatsapp', 'email', 'ligacao', 'nenhum')),
  criada_em timestamptz not null default now(),
  atualizada_em timestamptz not null default now()
);

comment on table public.lead_recoveries is
  'Nautilus (9921, 6.3 do pós-virada): a agenda de recuperação de um negócio perdido. Um toque por passo, canal escolhido na hora pela P7. Só servidor.';

create unique index if not exists lead_recoveries_uma_ativa
  on public.lead_recoveries (organization_id, lead_id) where situacao = 'ativa';
create index if not exists lead_recoveries_vencidas
  on public.lead_recoveries (proximo_em) where situacao = 'ativa';
create index if not exists lead_recoveries_do_contato
  on public.lead_recoveries (organization_id, contact_id) where situacao = 'ativa';

alter table public.lead_recoveries enable row level security;
revoke all on table public.lead_recoveries from anon, authenticated, service_role;
grant select, insert, update, delete on table public.lead_recoveries to service_role;
