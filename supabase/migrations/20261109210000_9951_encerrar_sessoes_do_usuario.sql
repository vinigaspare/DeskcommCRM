-- manifest: fn_encerrar_sessoes_do_usuario (só service_role) apaga as sessões de login de uma pessoa; o uso de um código de recuperação, que remove os fatores de segundo passo, passa a encerrar as sessões abertas da conta. Idempotente.
-- ---- encerrar as sessões de uma conta (migration 9951) ----
--
-- O código de recuperação remove todos os fatores de segundo passo da conta.
-- Sem fator, toda sessão aal1 que já estava aberta passaria a contar como
-- provada. Por isso, junto com a remoção, o servidor encerra todas as sessões
-- da pessoa: quem continuar precisa entrar de novo.
--
-- Apagar a linha de `auth.sessions` é o que o próprio Auth faz no "sair de
-- todos os lugares": no Supabase as refresh tokens da sessão caem junto (chave
-- estrangeira com cascade) e o `getUser()` passa a recusar o token de acesso
-- daquela sessão. Só o servidor chama: nenhum papel do PostgREST executa.
create or replace function public.fn_encerrar_sessoes_do_usuario(p_user_id uuid)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_n integer := 0;
begin
  if p_user_id is null then
    return 0;
  end if;
  delete from auth.sessions where user_id = p_user_id;
  get diagnostics v_n = row_count;
  return v_n;
end
$$;
revoke execute on function public.fn_encerrar_sessoes_do_usuario(uuid) from public, anon, authenticated;
grant execute on function public.fn_encerrar_sessoes_do_usuario(uuid) to service_role;
-- ---- fim: encerrar as sessões de uma conta (migration 9951) ----
