-- manifest: **Nautilus: esperar e ramificar nas automações.** Dois passos novos dentro de `automation_rules.actions`: `esperar` (1 minuto a 30 dias) e `se` (condições com saída sim e não, os caminhos dentro do próprio passo). Tabela `automation_rule_waits`: quando o motor chega numa espera, grava o evento, os passos da regra naquele momento, o caminho do próximo passo e a hora de retomar; a rodada `cron/automation-waits` (1×/min) retoma dali, com o lead e o contato relidos. Server-only como `scheduled_messages`: RLS ligada sem policy, `anon`/`authenticated` sem grant, `service_role` com os quatro. `automation_rule_runs_status_check` ganha `aguardando` (a execução parada numa espera); no `baseline.sql` o valor entra no bloco único do CHECK (0175). Sem função nova. Idempotente.

alter table public.automation_rule_runs
  drop constraint if exists automation_rule_runs_status_check;

alter table public.automation_rule_runs
  add constraint automation_rule_runs_status_check check (status in (
    'success',
    'partial',
    'failed',
    'adiado',
    'aguardando'
  ));

comment on column public.automation_rule_runs.status is
  'success = todas as ações funcionaram; partial = algumas falharam; failed = todas falharam; '
  'adiado = nada chegou ao cliente e ainda pode chegar — a regra espera a janela de envio do '
  'número, ou a mensagem ficou na fila do canal; aguardando = a execução está parada num passo '
  '"esperar" e volta sozinha na hora marcada (Nautilus, 9906).';

create table if not exists public.automation_rule_waits (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  rule_id uuid not null references public.automation_rules(id) on delete cascade,
  -- A linha da Atividade desta execução: a retomada acrescenta os passos nela.
  run_id uuid references public.automation_rule_runs(id) on delete set null,
  contact_id uuid references public.contacts(id) on delete cascade,
  -- O evento que disparou a regra, como o motor o recebeu (o event_log tem retenção).
  evento jsonb not null,
  -- Os passos da regra no momento em que a execução começou: a retomada segue
  -- ESTA versão, e o caminho aponta dentro dela.
  acoes jsonb not null,
  -- O próximo passo a rodar, como "2.sim.0" (índices e saídas do "se").
  caminho text not null,
  retomar_em timestamptz not null,
  status text not null default 'pendente',
  retomando_em timestamptz,
  motivo text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint automation_rule_waits_status_conhecido
    check (status in ('pendente', 'retomando', 'concluida', 'cancelada')),
  constraint automation_rule_waits_caminho_formato
    check (caminho ~ '^[0-9]+(\.(sim|nao)\.[0-9]+)*$'),
  constraint automation_rule_waits_evento_objeto check (jsonb_typeof(evento) = 'object'),
  constraint automation_rule_waits_acoes_lista check (jsonb_typeof(acoes) = 'array')
);

-- A rodada: só o que está para retomar, em ordem de horário.
create index if not exists automation_rule_waits_vencidas_idx
  on public.automation_rule_waits (retomar_em)
  where status in ('pendente', 'retomando');

-- A tela e a limpeza: as esperas de uma regra.
create index if not exists automation_rule_waits_regra_idx
  on public.automation_rule_waits (organization_id, rule_id, status);

comment on table public.automation_rule_waits is
  'Nautilus: a automação parada num passo "esperar". A rodada cron/automation-waits retoma no caminho gravado, com o lead e o contato relidos na hora. Server-only: RLS ligada sem policies; só o motor (service_role) lê e grava.';

alter table public.automation_rule_waits enable row level security;
revoke all on table public.automation_rule_waits from anon, authenticated, service_role;
grant select, insert, update, delete on table public.automation_rule_waits to service_role;

drop trigger if exists trg_automation_rule_waits_updated_at on public.automation_rule_waits;
create trigger trg_automation_rule_waits_updated_at
  before update on public.automation_rule_waits
  for each row execute function public.fn_set_updated_at();

notify pgrst, 'reload schema';
