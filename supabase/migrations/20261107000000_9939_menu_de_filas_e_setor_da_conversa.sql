-- manifest: **Menu de filas na entrada e setor da conversa.** Coluna `conversations.sector_id`, com FK composta para `attendant_sectors` (setor de outra empresa é recusado pelo banco) e `on delete set null (sector_id)`; o gatilho `trg_conversation_setor_por_episodio` limpa o setor quando a revisão do atendimento muda, porque a escolha vale para um episódio. Tabela server-only `conversation_queue_menus`, uma linha por episódio (`unique (conversation_id, service_revision)`): guarda o estado do menu (aguardando, tentativas inválidas, prazo, desfecho) e não entra em `conversations.metadata` porque precisa de unicidade por episódio, de índice para a varredura do prazo e de transição atômica. Funções `fn_menu_fila_abrir`, `_escolher`, `_invalida`, `_sair` e `_vencer`, só para `service_role`: a saída do menu pede o rodízio de novo por `fn_request_channel_routing`, e a varredura do prazo roda no tick do `routing-worker`, sem HTTP em gatilho. Nasce vazio e desligado: sem `settings.menu_filas.ativo` nenhuma linha nasce. Idempotente.

-- ---- menu de filas e setor da conversa (migration 9939) ----
-- A escolha do contato: é o que o rodízio lê. A FK composta, que garante a mesma
-- empresa, fica no fim: no baseline este bloco cria função e por isso vem antes da
-- VARREDURA anon, e `attendant_sectors` só nasce depois dela.
alter table public.conversations add column if not exists sector_id uuid;

create index if not exists idx_conversations_org_setor
  on public.conversations (organization_id, sector_id)
  where sector_id is not null;

comment on column public.conversations.sector_id is
  'Setor escolhido no menu de filas neste episódio de atendimento. Restringe o rodízio aos membros do setor; o gatilho trg_conversation_setor_por_episodio limpa quando service_revision muda.';

-- Quem volta depois de encerrado escolhe de novo: setor de um episódio antigo não
-- pode restringir o rodízio de um novo. O `when` deixa custo zero para quem não usa.
create or replace function public.fn_conversation_setor_por_episodio()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.service_revision is distinct from old.service_revision
     and new.sector_id is not distinct from old.sector_id then
    new.sector_id := null;
  end if;
  return new;
end;
$$;
revoke execute on function public.fn_conversation_setor_por_episodio() from public, anon, authenticated;

drop trigger if exists trg_conversation_setor_por_episodio on public.conversations;
create trigger trg_conversation_setor_por_episodio
  before update of service_revision on public.conversations
  for each row
  when (old.sector_id is not null)
  execute function public.fn_conversation_setor_por_episodio();

-- O estado do menu, por episódio. Só o servidor lê e grava (RLS ligada sem policy).
create table if not exists public.conversation_queue_menus (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  conversation_id uuid not null references public.conversations(id) on delete cascade,
  service_revision bigint not null,
  status text not null default 'aguardando',
  -- Por que saiu sem escolha, ou por que nem abriu. Nunca o texto do cliente.
  motivo text,
  invalid_attempts smallint not null default 0,
  ultima_resposta_id uuid,
  ultima_invalida_em timestamptz,
  sector_id uuid,
  menu_sent_at timestamptz,
  deadline_at timestamptz,
  resolved_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint conversation_queue_menus_status_conhecido
    check (status in ('aguardando', 'escolhido', 'sem_escolha', 'prazo', 'encerrado', 'dispensado')),
  constraint conversation_queue_menus_aguardando_tem_prazo
    check (status <> 'aguardando' or deadline_at is not null),
  constraint conversation_queue_menus_tentativas_positivas check (invalid_attempts >= 0),
  constraint conversation_queue_menus_um_por_episodio unique (conversation_id, service_revision)
);

create index if not exists idx_conversation_queue_menus_prazo
  on public.conversation_queue_menus (deadline_at)
  where status = 'aguardando';

comment on table public.conversation_queue_menus is
  'Menu de filas: uma linha por episódio de atendimento. Escreve só por fn_menu_fila_*; a saída pede o rodízio de novo e a varredura do prazo roda no tick do routing-worker. Server-only: RLS ligada sem policies.';

alter table public.conversation_queue_menus enable row level security;
revoke all on table public.conversation_queue_menus from anon, authenticated, service_role;
grant select, insert, update, delete on table public.conversation_queue_menus to service_role;

drop trigger if exists trg_conversation_queue_menus_updated_at on public.conversation_queue_menus;
create trigger trg_conversation_queue_menus_updated_at
  before update on public.conversation_queue_menus
  for each row execute function public.fn_set_updated_at();

-- Abre o episódio, ou devolve o que já existe: duas rodadas concorrentes acabam na
-- mesma linha. A conversa é conferida pela empresa E pela revisão corrente.
create or replace function public.fn_menu_fila_abrir(
  p_org uuid, p_conversation uuid, p_revision bigint, p_status text, p_motivo text, p_prazo timestamptz
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v public.conversation_queue_menus;
begin
  if p_status not in ('aguardando', 'dispensado') then
    raise exception 'menu_status_invalido' using errcode = '22023';
  end if;
  perform 1 from public.conversations c
   where c.organization_id = p_org and c.id = p_conversation and c.service_revision = p_revision;
  if not found then
    return null;
  end if;
  insert into public.conversation_queue_menus
    (organization_id, conversation_id, service_revision, status, motivo, deadline_at, resolved_at)
  values
    (p_org, p_conversation, p_revision, p_status, p_motivo,
     case when p_status = 'aguardando' then p_prazo end,
     case when p_status = 'dispensado' then clock_timestamp() end)
  on conflict (conversation_id, service_revision) do nothing
  returning * into v;
  if v.id is null then
    select * into v from public.conversation_queue_menus m
     where m.organization_id = p_org and m.conversation_id = p_conversation and m.service_revision = p_revision;
  end if;
  return to_jsonb(v);
end;
$$;
revoke execute on function public.fn_menu_fila_abrir(uuid, uuid, bigint, text, text, timestamptz) from public, anon, authenticated;
grant execute on function public.fn_menu_fila_abrir(uuid, uuid, bigint, text, text, timestamptz) to service_role;

-- O contato escolheu: grava o setor e libera o rodízio, na mesma transação.
-- Conversa que ganhou dono à mão no meio do caminho não é tocada.
create or replace function public.fn_menu_fila_escolher(p_org uuid, p_menu uuid, p_sector uuid)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  m public.conversation_queue_menus;
  v_dono uuid;
begin
  select * into m from public.conversation_queue_menus
   where organization_id = p_org and id = p_menu for update;
  if not found then
    return 'inexistente';
  end if;
  if m.status <> 'aguardando' then
    return 'ja_resolvido';
  end if;
  perform 1 from public.attendant_sectors s where s.organization_id = p_org and s.id = p_sector;
  if not found then
    return 'setor_invalido';
  end if;
  select c.assigned_to_user_id into v_dono from public.conversations c
   where c.organization_id = p_org and c.id = m.conversation_id for no key update;
  if v_dono is not null then
    update public.conversation_queue_menus
       set status = 'encerrado', motivo = 'dono_manual', resolved_at = clock_timestamp()
     where organization_id = p_org and id = p_menu;
    return 'dono_manual';
  end if;
  update public.conversations set sector_id = p_sector
   where organization_id = p_org and id = m.conversation_id;
  update public.conversation_queue_menus
     set status = 'escolhido', sector_id = p_sector, resolved_at = clock_timestamp()
   where organization_id = p_org and id = p_menu;
  perform public.fn_request_channel_routing(p_org, m.conversation_id);
  return 'escolhido';
end;
$$;
revoke execute on function public.fn_menu_fila_escolher(uuid, uuid, uuid) from public, anon, authenticated;
grant execute on function public.fn_menu_fila_escolher(uuid, uuid, uuid) to service_role;

-- Conta a resposta inválida. A mesma mensagem conta uma vez, porque o evento pode
-- voltar pelo ritmo do canal. 0 = dentro do intervalo, ignorada. -1 = passou do
-- limite: quem chama tira do menu.
create or replace function public.fn_menu_fila_invalida(
  p_org uuid, p_menu uuid, p_mensagem uuid, p_limite integer, p_quando timestamptz, p_intervalo_s integer
)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  m public.conversation_queue_menus;
begin
  select * into m from public.conversation_queue_menus
   where organization_id = p_org and id = p_menu for update;
  if not found or m.status <> 'aguardando' then
    return null;
  end if;
  if m.ultima_resposta_id = p_mensagem then
    return m.invalid_attempts;
  end if;
  -- Rajada: dentro do intervalo não conta, não responde e não tira do menu.
  if m.ultima_invalida_em is not null
     and p_quando < m.ultima_invalida_em + make_interval(secs => p_intervalo_s) then
    return 0;
  end if;
  if m.invalid_attempts >= p_limite then
    return -1;
  end if;
  update public.conversation_queue_menus
     set invalid_attempts = invalid_attempts + 1,
         ultima_resposta_id = p_mensagem,
         ultima_invalida_em = p_quando
   where organization_id = p_org and id = p_menu
   returning * into m;
  return m.invalid_attempts;
end;
$$;
revoke execute on function public.fn_menu_fila_invalida(uuid, uuid, uuid, integer, timestamptz, integer) from public, anon, authenticated;
grant execute on function public.fn_menu_fila_invalida(uuid, uuid, uuid, integer, timestamptz, integer) to service_role;

-- Sai do menu sem setor e pede o rodízio geral. `fn_request_channel_routing` não
-- faz nada em conversa com dono ou encerrada, então não toca em quem já foi atendido.
create or replace function public.fn_menu_fila_sair(p_org uuid, p_menu uuid, p_status text, p_motivo text)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_conversa uuid;
begin
  if p_status not in ('sem_escolha', 'prazo', 'encerrado') then
    raise exception 'menu_status_invalido' using errcode = '22023';
  end if;
  update public.conversation_queue_menus
     set status = p_status, motivo = p_motivo, resolved_at = clock_timestamp()
   where organization_id = p_org and id = p_menu and status = 'aguardando'
   returning conversation_id into v_conversa;
  if v_conversa is null then
    return false;
  end if;
  perform public.fn_request_channel_routing(p_org, v_conversa);
  return true;
end;
$$;
revoke execute on function public.fn_menu_fila_sair(uuid, uuid, text, text) from public, anon, authenticated;
grant execute on function public.fn_menu_fila_sair(uuid, uuid, text, text) to service_role;

-- A saída por prazo. Chamada no tick do routing-worker: não depende de nova
-- mensagem, e o gatilho nunca faz HTTP.
create or replace function public.fn_menu_fila_vencer(p_agora timestamptz, p_limite integer, p_org uuid default null)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  r record;
  n integer := 0;
begin
  for r in
    select m.id, m.organization_id, m.conversation_id
      from public.conversation_queue_menus m
     where m.status = 'aguardando' and m.deadline_at <= p_agora
       and (p_org is null or m.organization_id = p_org)
     order by m.deadline_at
     limit p_limite
     for update skip locked
  loop
    update public.conversation_queue_menus
       set status = 'prazo', motivo = 'sem_resposta', resolved_at = clock_timestamp()
     where id = r.id;
    perform public.fn_request_channel_routing(r.organization_id, r.conversation_id);
    n := n + 1;
  end loop;
  return n;
end;
$$;
revoke execute on function public.fn_menu_fila_vencer(timestamptz, integer, uuid) from public, anon, authenticated;
grant execute on function public.fn_menu_fila_vencer(timestamptz, integer, uuid) to service_role;

-- ---- menu de filas: setor da mesma empresa (migration 9939) ----
do $$
begin
  if not exists (
    select 1 from pg_constraint
     where conname = 'conversations_sector_da_mesma_empresa_fkey'
       and conrelid = 'public.conversations'::regclass
  ) then
    alter table public.conversations
      add constraint conversations_sector_da_mesma_empresa_fkey
      foreign key (organization_id, sector_id)
      references public.attendant_sectors (organization_id, id)
      on delete set null (sector_id);
  end if;
  if not exists (
    select 1 from pg_constraint
     where conname = 'conversation_queue_menus_setor_da_mesma_empresa'
       and conrelid = 'public.conversation_queue_menus'::regclass
  ) then
    alter table public.conversation_queue_menus
      add constraint conversation_queue_menus_setor_da_mesma_empresa
      foreign key (organization_id, sector_id)
      references public.attendant_sectors (organization_id, id)
      on delete set null (sector_id);
  end if;
end $$;
