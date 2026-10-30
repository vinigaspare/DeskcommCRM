-- manifest: **Nautilus: campanha de e-mail pelo Resend.** `campaigns` ganha `canal` (`whatsapp`, o de sempre, ou `email`); o número (`channel_session_id`) passa a ser exigido só no canal WhatsApp. A campanha de e-mail guarda assunto, pré-cabeçalho, formato (`simples`, o editor do CRM, ou `html`, colado), o HTML colado, o domínio de envio (`email_dominio_id`), o remetente (a parte antes do @) e o nome de exibição. `campaign_recipients` ganha `email_id` (o id da mensagem no Resend, chave dos eventos do webhook) e as datas de clique, devolução e reclamação; abertura reusa `read_at` e entrega reusa `delivered_at`. Tabelas novas, só do servidor (RLS sem policy, só `service_role`): `email_dominios` (o domínio de cada empresa na conta Resend da plataforma, com os registros DNS e o estado da verificação; um domínio pertence a UMA empresa) e `email_descadastros` (hash do e-mail que pediu para sair, devolveu ou marcou spam: bloqueia os próximos envios daquela empresa). Sem função nova, então o espelho fica no fim do `baseline.sql`. Idempotente.

create table if not exists public.email_dominios (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  dominio text not null,
  resend_domain_id text not null,
  status text not null default 'not_started',
  registros jsonb not null default '[]'::jsonb,
  regiao text,
  verificado_em timestamptz,
  conferido_em timestamptz,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint email_dominios_formato check (dominio ~ '^([a-z0-9]([a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,}$'),
  constraint email_dominios_status_conhecido check (status in (
    'not_started', 'pending', 'verified', 'failed', 'temporary_failure',
    'partially_verified', 'partially_failed'
  )),
  constraint email_dominios_registros_lista check (jsonb_typeof(registros) = 'array')
);

-- Um domínio é de UMA empresa: sem isto, uma segunda empresa mandaria em nome do
-- domínio de outra só por digitar o mesmo nome.
create unique index if not exists email_dominios_dominio_uk on public.email_dominios (dominio);
create unique index if not exists email_dominios_resend_uk on public.email_dominios (resend_domain_id);
create unique index if not exists email_dominios_org_id_uk on public.email_dominios (organization_id, id);

comment on table public.email_dominios is
  'Domínio de envio de e-mail de cada empresa (Nautilus), criado na conta Resend da plataforma. Server-only: RLS sem policies; as telas usam /api/v1/email/dominios.';

alter table public.email_dominios enable row level security;
revoke all on table public.email_dominios from anon, authenticated, service_role;
grant select, insert, update, delete on table public.email_dominios to service_role;

drop trigger if exists trg_email_dominios_updated_at on public.email_dominios;
create trigger trg_email_dominios_updated_at
  before update on public.email_dominios
  for each row execute function public.fn_set_updated_at();

create table if not exists public.email_descadastros (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  -- SHA-256 do e-mail em minúsculas e sem espaços: a lista bloqueia sem guardar o endereço.
  email_hash text not null,
  -- Só para a tela reconhecer a linha ("m…@gmail.com"), nunca o endereço inteiro.
  email_mascarado text not null,
  motivo text not null,
  campaign_id uuid references public.campaigns(id) on delete set null,
  created_at timestamptz not null default now(),
  constraint email_descadastros_motivo_conhecido check (motivo in ('descadastro', 'devolucao', 'reclamacao', 'manual')),
  constraint email_descadastros_hash_formato check (email_hash ~ '^[0-9a-f]{64}$')
);

create unique index if not exists email_descadastros_org_hash_uk
  on public.email_descadastros (organization_id, email_hash);

comment on table public.email_descadastros is
  'E-mails que não recebem mais campanha daquela empresa (Nautilus): descadastro pelo link, devolução definitiva, marcação de spam ou inclusão manual. Server-only: RLS sem policies.';

alter table public.email_descadastros enable row level security;
revoke all on table public.email_descadastros from anon, authenticated, service_role;
grant select, insert, update, delete on table public.email_descadastros to service_role;

alter table public.campaigns
  add column if not exists canal text not null default 'whatsapp',
  add column if not exists email_assunto text,
  add column if not exists email_pre_cabecalho text,
  add column if not exists email_formato text,
  add column if not exists email_html text,
  add column if not exists email_dominio_id uuid,
  add column if not exists email_remetente text,
  add column if not exists email_nome text;

alter table public.campaigns alter column channel_session_id drop not null;

alter table public.campaigns drop constraint if exists campaigns_canal_check;
alter table public.campaigns add constraint campaigns_canal_check check (canal in ('whatsapp', 'email'));

alter table public.campaigns drop constraint if exists campaigns_whatsapp_exige_numero;
alter table public.campaigns add constraint campaigns_whatsapp_exige_numero
  check (canal <> 'whatsapp' or channel_session_id is not null);

alter table public.campaigns drop constraint if exists campaigns_email_completo;
alter table public.campaigns add constraint campaigns_email_completo check (
  canal <> 'email' or (
    email_dominio_id is not null
    and email_formato in ('simples', 'html')
    and email_remetente ~ '^[a-z0-9]([a-z0-9._-]{0,62}[a-z0-9])?$'
  )
);

alter table public.campaigns drop constraint if exists campaigns_email_tamanhos;
alter table public.campaigns add constraint campaigns_email_tamanhos check (
  (email_assunto is null or char_length(email_assunto) <= 200)
  and (email_pre_cabecalho is null or char_length(email_pre_cabecalho) <= 200)
  and (email_nome is null or char_length(email_nome) <= 80)
  and (email_html is null or octet_length(email_html) <= 400000)
);

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'campaigns_email_dominio_org_fk') then
    alter table public.campaigns
      add constraint campaigns_email_dominio_org_fk
      foreign key (organization_id, email_dominio_id)
      references public.email_dominios (organization_id, id)
      on delete restrict;
  end if;
end $$;

alter table public.campaign_recipients
  add column if not exists email_id text,
  add column if not exists clicked_at timestamptz,
  add column if not exists bounced_at timestamptz,
  add column if not exists complained_at timestamptz;

create unique index if not exists campaign_recipients_email_id_uk
  on public.campaign_recipients (email_id)
  where email_id is not null;

comment on column public.campaigns.canal is
  'whatsapp (pelo número em channel_session_id) ou email (pelo Resend da plataforma, com o domínio em email_dominio_id).';
comment on column public.campaign_recipients.email_id is
  'Id da mensagem no Resend. É por ele que o webhook /api/v1/webhooks/resend acha o destinatário.';

notify pgrst, 'reload schema';
