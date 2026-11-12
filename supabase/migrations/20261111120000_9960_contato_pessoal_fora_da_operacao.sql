-- manifest: Conversa, mensagens e notas de contato pessoal saem da leitura pela sessão em todos os papéis (REST e tempo real), por policy restritiva com a lista de contatos pessoais resolvida uma vez por consulta, porque só as rotas da conversa e do histórico escondiam o contato pessoal. Idempotente.
-- ---- contato pessoal fora da operação também pela REST e pelo tempo real (migration 9960) ----
--
-- Spec 21: a conversa de contato marcado como pessoal sai da operação, em
-- todos os papéis. A rota da conversa e a do histórico já respondiam 404, mas a
-- RLS só olhava a marca no ramo de participante de `conversations_select`.
-- Quem tinha escopo na conversa lia a linha, as mensagens e as notas pela REST e
-- recebia tudo pelo `postgres_changes` do Realtime, que aplica a mesma RLS.
--
-- A régua mora numa policy RESTRITIVA de SELECT, separada das permissivas: ela
-- soma com qualquer ramo que conceda a linha (escopo, participante, plataforma),
-- e nenhuma troca futura da permissiva de leitura a desfaz.
--
-- Os ids vêm de uma função `security definer` estável, e não de um `select` em
-- `contacts` dentro da policy: a leitura de `contacts` pela sessão passa por
-- outras policies restritivas (MFA, suporte) e, quando elas escondem a ficha, a
-- lista sairia vazia e a conversa voltaria a aparecer. A forma `not in
-- (select ...)`, sem correlação, vira um subplano único por consulta: a caixa de
-- entrada não paga a pergunta por linha (ver
-- tests/invariants/escopo-da-conversa-avaliado-uma-vez.test.ts).
--
-- `messages_select` e `conversation_notes_select` dependem da visibilidade da
-- conversa, então caem junto para quem é membro. O ramo do admin da plataforma
-- nas duas não passa pela conversa; ele ganha a mesma restrição aqui.
-- Escrita do servidor (chave de serviço e funções `security definer`) não muda.
create or replace function public.fn_contatos_pessoais_da_sessao()
returns setof uuid
language sql stable security definer
set search_path = public, pg_temp as $$
  select c.id
    from public.contacts c
   where c.is_personal
     and ((select public.fn_is_platform_admin())
          or c.organization_id in (select public.fn_user_org_ids()));
$$;
revoke execute on function public.fn_contatos_pessoais_da_sessao() from public, anon;
grant execute on function public.fn_contatos_pessoais_da_sessao() to authenticated, service_role;

drop policy if exists conversa_de_contato_pessoal_fora_da_operacao on public.conversations;
create policy conversa_de_contato_pessoal_fora_da_operacao on public.conversations
  as restrictive for select to anon, authenticated
  using (
    contact_id is null
    or contact_id not in (select public.fn_contatos_pessoais_da_sessao())
  );

drop policy if exists mensagem_de_contato_pessoal_fora_da_operacao on public.messages;
create policy mensagem_de_contato_pessoal_fora_da_operacao on public.messages
  as restrictive for select to anon, authenticated
  using (
    not coalesce((select public.fn_is_platform_admin()), false)
    or exists (
      select 1 from public.conversations c
       where c.id = messages.conversation_id
         and c.organization_id = messages.organization_id
    )
  );

drop policy if exists nota_de_contato_pessoal_fora_da_operacao on public.conversation_notes;
create policy nota_de_contato_pessoal_fora_da_operacao on public.conversation_notes
  as restrictive for select to anon, authenticated
  using (
    not coalesce((select public.fn_is_platform_admin()), false)
    or exists (
      select 1 from public.conversations c
       where c.id = conversation_notes.conversation_id
         and c.organization_id = conversation_notes.organization_id
    )
  );

notify pgrst, 'reload schema';
-- ---- fim: contato pessoal fora da operação também pela REST e pelo tempo real (migration 9960) ----
