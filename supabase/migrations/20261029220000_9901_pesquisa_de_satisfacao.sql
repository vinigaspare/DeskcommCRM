-- manifest: **Nautilus: a pesquisa de satisfação (CSAT) ao encerrar.** Tabela `csat_surveys`, uma por episódio de atendimento (`unique (conversation_id, service_revision)`): quando o atendente encerra a conversa e a empresa ligou `settings.csat.ativo`, a rota de encerramento grava a pesquisa e manda a pergunta (nota de 1 a 5). A resposta é reconhecida ANTES de a mensagem entrar, pelo gatilho `trg_csat_resposta_antes_de_entrar` (BEFORE INSERT em `messages`): mensagem recebida que é só uma nota (`fn_csat_nota_da_resposta`), numa conversa ainda encerrada, com pesquisa enviada há menos de 24 h no MESMO episódio, grava a nota e recebe o `service_revision` do episódio encerrado. Com a revisão preenchida, `fn_service_inbound` sai cedo (`m.service_revision is not null`): a nota NÃO reabre a conversa, não abre demanda e não volta para a fila; o passo `respostaDePesquisa` de `lib/channels/pos-entrada.ts` pula o despacho da IA e agradece. Qualquer outra mensagem segue o caminho de sempre e reabre. Server-only: RLS ligada sem policy, só `service_role` com grant; o relatório lê por `/api/v1/metrics/csat`. Cria função, então o espelho no `baseline.sql` entra ANTES da VARREDURA anon, e cada função revoga EXECUTE de public/anon/authenticated explicitamente. Idempotente.

create table if not exists public.csat_surveys (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  conversation_id uuid not null references public.conversations(id) on delete cascade,
  contact_id uuid not null references public.contacts(id) on delete cascade,
  -- O episódio avaliado: a revisão da conversa no encerramento.
  service_revision bigint not null,
  -- Quem atendeu (dono da conversa ao encerrar) e quem encerrou.
  attendant_user_id uuid references auth.users(id) on delete set null,
  closed_by uuid references auth.users(id) on delete set null,
  status text not null default 'sent',
  score smallint,
  question_message_id uuid not null default gen_random_uuid(),
  answer_message_id uuid,
  sent_at timestamptz not null default now(),
  answered_at timestamptz,
  error_message text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint csat_surveys_status_conhecido check (status in ('sent', 'answered', 'failed')),
  constraint csat_surveys_nota_de_1_a_5 check (score is null or score between 1 and 5),
  constraint csat_surveys_respondida_tem_nota check (status <> 'answered' or score is not null)
);

create unique index if not exists csat_surveys_episodio_uk
  on public.csat_surveys (conversation_id, service_revision);
create index if not exists csat_surveys_relatorio_idx
  on public.csat_surveys (organization_id, sent_at desc);
create index if not exists csat_surveys_aberta_idx
  on public.csat_surveys (conversation_id, sent_at desc)
  where status = 'sent';

comment on table public.csat_surveys is
  'Pesquisa de satisfação (nota de 1 a 5) enviada ao encerrar um atendimento, uma por episódio. A resposta é gravada pelo gatilho trg_csat_resposta_antes_de_entrar em messages. Server-only: RLS sem policies; o relatório usa /api/v1/metrics/csat.';

alter table public.csat_surveys enable row level security;
revoke all on table public.csat_surveys from anon, authenticated, service_role;
grant select, insert, update, delete on table public.csat_surveys to service_role;

drop trigger if exists trg_csat_surveys_updated_at on public.csat_surveys;
create trigger trg_csat_surveys_updated_at
  before update on public.csat_surveys
  for each row execute function public.fn_set_updated_at();

-- A nota que a mensagem traz, ou null. Só a mensagem que É uma nota: "5",
-- "5!", "nota 4", "3 estrelas", "4/5". Texto com uma nota no meio ("dou 5 mas
-- o preço…") não é resposta de pesquisa: é conversa, e reabre como sempre.
create or replace function public.fn_csat_nota_da_resposta(p_body text)
returns smallint
language sql
immutable
set search_path = ''
as $$
  select (substring(lower(btrim(coalesce(p_body, '')))
           from '^(?:nota\s*)?([1-5])(?:\s*(?:estrelas?|/\s*5))?[\s!.]*$'))::smallint;
$$;
revoke execute on function public.fn_csat_nota_da_resposta(text) from public, anon, authenticated;
grant execute on function public.fn_csat_nota_da_resposta(text) to service_role;

create or replace function public.fn_csat_resposta_antes_de_entrar()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_nota smallint;
  v_pesquisa uuid;
  v_revisao bigint;
begin
  if new.direction <> 'inbound' or new.service_revision is not null or new.conversation_id is null then
    return new;
  end if;
  v_nota := public.fn_csat_nota_da_resposta(new.body);
  if v_nota is null then
    return new;
  end if;
  select s.id, s.service_revision into v_pesquisa, v_revisao
    from public.csat_surveys s
    join public.conversations c
      on c.id = s.conversation_id and c.organization_id = s.organization_id
   where s.organization_id = new.organization_id
     and s.conversation_id = new.conversation_id
     and s.status = 'sent'
     and s.sent_at > now() - interval '24 hours'
     and c.status in ('closed', 'resolved', 'archived')
     and c.service_revision = s.service_revision
   order by s.sent_at desc
   limit 1
   for update of s;
  if v_pesquisa is null then
    return new;
  end if;
  update public.csat_surveys
     set status = 'answered',
         score = v_nota,
         answered_at = coalesce(new.sent_at, now()),
         answer_message_id = new.id
   where id = v_pesquisa and organization_id = new.organization_id;
  -- A nota pertence ao episódio encerrado: com a revisão preenchida,
  -- `fn_service_inbound` sai cedo e a conversa não reabre.
  new.service_revision := v_revisao;
  return new;
end;
$$;
revoke execute on function public.fn_csat_resposta_antes_de_entrar() from public, anon, authenticated;

drop trigger if exists trg_csat_resposta_antes_de_entrar on public.messages;
create trigger trg_csat_resposta_antes_de_entrar
  before insert on public.messages
  for each row execute function public.fn_csat_resposta_antes_de_entrar();
