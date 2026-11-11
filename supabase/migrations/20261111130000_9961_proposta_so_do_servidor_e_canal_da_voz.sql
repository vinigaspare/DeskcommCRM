-- manifest: As propostas do flywheel (flywheel_distiller_proposals) passam a ser escritas só pelo servidor, com leitura para os membros da empresa, porque a policy genérica deixava qualquer membro trocar o texto que o administrador aprova; e voice_calls.asterisk_channel_id ganha o formato fixo de UUID, que é o que todos os caminhos gravam e o que o AudioSocket do Asterisk espera, com as linhas fora do formato saneadas antes. Idempotente.
-- ---- proposta só do servidor e canal da voz (migration 9961) ----
--
-- 1. Propostas do flywheel. A tabela nasceu sem RLS e recebeu da varredura
-- `fn_proteger_tabelas_de_organizacao` a policy genérica `for all` por
-- organização: qualquer membro, inclusive viewer, gravava `content` pela REST.
-- Quem escreve de verdade é o servidor (o destilador e a ferramenta de memória,
-- pela chave de serviço, e a aplicação, que marca `applied_*`), então a sessão
-- fica só com a leitura. A aplicação também confere o texto que a tela mostrou
-- (`lib/ai/apply-proposal.ts`).
alter table public.flywheel_distiller_proposals enable row level security;
drop policy if exists tenant_isolation_flywheel_distiller_proposals_all
  on public.flywheel_distiller_proposals;
drop policy if exists flywheel_distiller_proposals_select_membro
  on public.flywheel_distiller_proposals;
create policy flywheel_distiller_proposals_select_membro
  on public.flywheel_distiller_proposals
  for select to authenticated
  using (organization_id in (select * from public.fn_user_org_ids()));
revoke all on table public.flywheel_distiller_proposals from anon;
revoke insert, update, delete, truncate on table public.flywheel_distiller_proposals
  from authenticated;
grant select on table public.flywheel_distiller_proposals to authenticated;

-- 2. O canal da ligação. `asterisk_channel_id` vira o id do canal no ARI e o
-- primeiro argumento do `AudioSocket()` do dialplan, que exige UUID. Todo
-- caminho que grava a coluna gera `randomUUID()` (a rota de ligação, a ligação
-- pedida pela IA e as chamadas de entrada), mas a coluna aceitava qualquer
-- texto de quem tem papel para gravar a linha. Antes do CHECK, o que já está
-- fora do formato é saneado: a ligação ainda na fila (`starting`) é encerrada
-- como falha, para não ser discada, e o valor fora do formato é apagado.
update public.voice_calls
   set status = 'ended',
       end_reason = 'failed',
       ended_at = coalesce(ended_at, now())
 where status = 'starting'
   and asterisk_channel_id is not null
   and asterisk_channel_id !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$';

update public.voice_calls
   set asterisk_channel_id = null
 where asterisk_channel_id is not null
   and asterisk_channel_id !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$';

do $$
begin
  if not exists (
    select 1 from pg_constraint
     where conname = 'voice_calls_asterisk_channel_id_formato'
       and conrelid = 'public.voice_calls'::regclass
  ) then
    alter table public.voice_calls
      add constraint voice_calls_asterisk_channel_id_formato
      check (
        asterisk_channel_id is null
        or asterisk_channel_id ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
      ) not valid;
  end if;
end $$;
alter table public.voice_calls validate constraint voice_calls_asterisk_channel_id_formato;

notify pgrst, 'reload schema';
-- ---- fim: proposta só do servidor e canal da voz (migration 9961) ----
