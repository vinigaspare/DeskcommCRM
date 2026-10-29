-- manifest: **Nautilus: a mensagem agendada pelo atendente.** Tabela `scheduled_messages`: o atendente escreve no Inbox, escolhe dia e hora, e a rodada `cron/scheduled-messages` (1×/min) envia pelo MESMO `sendMessageHandler` da resposta manual, em nome de quem agendou (`actor.type = user`). `cancel_if_replied` (ligado por padrão) cancela sozinho o envio quando o cliente escreve depois do agendamento (`conversations.last_inbound_at > created_at`): confirmação de consulta que o cliente já respondeu não sai repetida. `message_id` nasce na criação e é o `internalMessageId` do envio, então uma rodada repetida depois de queda relê a mensagem em vez de mandar de novo. Server-only como `map_provider_credentials`: RLS ligada sem policy, `anon`/`authenticated` sem grant, `service_role` com os quatro; a tela fala só pelas rotas `/api/v1/conversations/[id]/scheduled-messages`, que filtram `organization_id` pela sessão. Sem função nova (nada a revogar de anon), então o espelho no apêndice do `baseline.sql` pode ficar no fim. Idempotente (`if not exists`, par drop/create no gatilho).

create table if not exists public.scheduled_messages (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  conversation_id uuid not null references public.conversations(id) on delete cascade,
  contact_id uuid not null references public.contacts(id) on delete cascade,
  body text not null,
  send_at timestamptz not null,
  cancel_if_replied boolean not null default true,
  status text not null default 'pending',
  created_by uuid not null references auth.users(id) on delete cascade,
  -- O id da mensagem que vai nascer no envio. Chave de idempotência do envio.
  message_id uuid not null default gen_random_uuid(),
  sending_at timestamptz,
  sent_at timestamptz,
  cancelled_at timestamptz,
  cancelled_by uuid references auth.users(id) on delete set null,
  cancel_reason text,
  error_message text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint scheduled_messages_status_conhecido
    check (status in ('pending', 'sending', 'sent', 'cancelled', 'failed')),
  constraint scheduled_messages_motivo_conhecido
    check (cancel_reason is null or cancel_reason in ('atendente', 'cliente_respondeu', 'sem_acesso')),
  constraint scheduled_messages_corpo_tamanho
    check (char_length(body) between 1 and 4096)
);

create unique index if not exists scheduled_messages_message_id_uk
  on public.scheduled_messages (message_id);

-- A rodada: só o que está para sair, em ordem de horário.
create index if not exists scheduled_messages_vencidas_idx
  on public.scheduled_messages (send_at)
  where status in ('pending', 'sending');

-- A tela: as agendadas de uma conversa.
create index if not exists scheduled_messages_conversa_idx
  on public.scheduled_messages (organization_id, conversation_id, status);

comment on table public.scheduled_messages is
  'Mensagem que o atendente agendou no Inbox para sair num dia e hora. Enviada pela rodada cron/scheduled-messages em nome de quem agendou. Server-only: RLS ligada sem policies; a tela usa as rotas /api/v1/conversations/[id]/scheduled-messages.';
comment on column public.scheduled_messages.cancel_if_replied is
  'Ligado: se o cliente escrever depois do agendamento (conversations.last_inbound_at > created_at), a mensagem é cancelada com cancel_reason = cliente_respondeu em vez de sair.';
comment on column public.scheduled_messages.message_id is
  'Id da mensagem que nasce no envio (internalMessageId do sendMessageHandler). Repetir o envio relê a mensagem em vez de mandar de novo.';

alter table public.scheduled_messages enable row level security;
revoke all on table public.scheduled_messages from anon, authenticated, service_role;
grant select, insert, update, delete on table public.scheduled_messages to service_role;

drop trigger if exists trg_scheduled_messages_updated_at on public.scheduled_messages;
create trigger trg_scheduled_messages_updated_at
  before update on public.scheduled_messages
  for each row execute function public.fn_set_updated_at();
