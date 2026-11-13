-- manifest: a automação reserva a chave (regra, evento) antes de executar (tabela automation_rule_event_claims, só servidor), para o mesmo evento drenado de novo não repetir envio, webhook ou troca de etapa; e a leitura do e-mail grava só o ponteiro dela (fn_email_gravar_leitura), sem regravar o metadata inteiro do canal por cima do portão da IA, da pausa, da reconexão ou do arquivamento

-- ---- reserva por evento e ponteiro do e-mail: a função do ponteiro (migration 9973) ----
--
-- Cria função: entra ANTES da VARREDURA anon.
--
-- A rodada do e-mail lê a caixa no começo e grava no fim, e a leitura pode levar
-- até 20 s por caixa. Gravar `metadata` inteiro com a foto do começo desfazia o
-- que outra escrita pôs no canal nesse meio: o portão da IA, a pausa, a
-- reconexão da caixa. Esta função mescla em `metadata.email` só as chaves do
-- ponteiro da leitura e atualiza o estado do canal, e só quando a caixa ainda é
-- a que foi lida: não arquivada, com a mesma senha cifrada (a reconexão sempre
-- grava uma nova) e o mesmo servidor e usuário. Devolve se gravou.
--
-- `security invoker` e só para `service_role`, como `fn_definir_pausa_de_canal`:
-- quem chama é o cron da rodada, com a chave de serviço.
create or replace function public.fn_email_gravar_leitura(
  p_org uuid,
  p_canal uuid,
  p_senha_lida text,
  p_imap_host text,
  p_usuario text,
  p_ponteiro jsonb
)
returns boolean
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_ponteiro jsonb;
  v_linhas integer;
begin
  if p_ponteiro is null or jsonb_typeof(p_ponteiro) <> 'object' then
    raise exception 'ponteiro da leitura inválido' using errcode = '22023';
  end if;

  -- Só as chaves da leitura. Servidor, usuário, nome e qualquer outra chave do
  -- canal são de quem conecta a caixa, nunca da rodada.
  select coalesce(jsonb_object_agg(e.k, e.v), '{}'::jsonb)
    into v_ponteiro
    from jsonb_each(p_ponteiro) as e(k, v)
   where e.k in ('ultimaUid', 'uidValidity', 'ultimaLeitura', 'erro', 'falhaPendente', 'ultimaPulada');

  update public.channel_sessions
     set metadata = jsonb_set(
           coalesce(metadata, '{}'::jsonb),
           '{email}',
           coalesce(metadata -> 'email', '{}'::jsonb) || v_ponteiro,
           true
         ),
         status = case when (v_ponteiro ->> 'erro') is null then 'WORKING' else 'FAILED' end,
         status_reason = case when (v_ponteiro ->> 'erro') is null then null else 'email_leitura_falhou' end
   where organization_id = p_org
     and id = p_canal
     and archived_at is null
     -- A senha chega como a REST a serializa (bytea em texto, `\x...`), a
     -- mesma forma que a rodada leu.
     and email_password_encrypted::text is not distinct from p_senha_lida
     and metadata -> 'email' ->> 'imapHost' is not distinct from p_imap_host
     and metadata -> 'email' ->> 'usuario' is not distinct from p_usuario;

  get diagnostics v_linhas = row_count;
  return v_linhas > 0;
end;
$$;

revoke execute on function public.fn_email_gravar_leitura(uuid, uuid, text, text, text, jsonb)
  from public, anon, authenticated;
grant execute on function public.fn_email_gravar_leitura(uuid, uuid, text, text, text, jsonb)
  to service_role;

-- ---- fim: reserva por evento e ponteiro do e-mail, a função do ponteiro (migration 9973) ----

-- ---- reserva por evento e ponteiro do e-mail: a reserva da regra por evento (migration 9973) ----
--
-- Sem função: fica depois da VARREDURA anon, ao lado da reserva por contato (0740).
--
-- O motor da automação executava as ações e só depois gravava o run, sem perguntar
-- se aquela regra já tinha rodado para aquele evento. Um evento que voltava à fila
-- (gravação final do dreno que falhou, ou handler que passou da janela do
-- reclamador) rodava a regra de novo: mensagem, e-mail, webhook e troca de etapa
-- saíam em dobro. A reserva é tomada com `insert ... on conflict do nothing` sobre
-- a chave única, depois da pré-checagem de adiamento (reservar antes consumiria a
-- execução de um evento que só foi adiado) e antes das ações: quem insere
-- executa, quem recebe lista vazia pula a regra.
--
-- `on delete cascade` nas três pontas: a reserva é a chave de uma decisão, e a
-- poda do `event_log` a leva junto (índice por evento para essa poda). Só o
-- servidor: RLS ligada sem policy e nenhum privilégio de navegador, como a
-- reserva por contato.
create table if not exists public.automation_rule_event_claims (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  rule_id uuid not null references public.automation_rules(id) on delete cascade,
  event_id uuid not null references public.event_log(id) on delete cascade,
  created_at timestamptz not null default now()
);

create unique index if not exists uq_automation_rule_event_claims_org_regra_evento
  on public.automation_rule_event_claims (organization_id, rule_id, event_id);

create index if not exists idx_automation_rule_event_claims_evento
  on public.automation_rule_event_claims (event_id);

alter table public.automation_rule_event_claims enable row level security;

comment on table public.automation_rule_event_claims is
  'Reserva da chave (organization_id, rule_id, event_id): o motor da automação insere aqui antes de executar as ações de uma regra; quem recebe lista vazia (on conflict do nothing) não executa. Impede que o mesmo evento drenado de novo repita os efeitos da regra. Só o servidor lê e escreve.';

revoke all on public.automation_rule_event_claims from public, anon, authenticated;
grant all on public.automation_rule_event_claims to service_role;

notify pgrst, 'reload schema';

-- ---- fim: reserva por evento e ponteiro do e-mail, a reserva da regra por evento (migration 9973) ----
