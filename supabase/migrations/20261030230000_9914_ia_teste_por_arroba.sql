-- manifest: **Nautilus: modo de teste da IA por @ (Instagram).** O modo de teste do agente só reconhecia testador por telefone, e o contato do Instagram não tem telefone. O canal ganha a lista `metadata.ai_test_handles` (o @ sem arroba, minúsculo), gravada por `fn_configurar_handles_de_teste_canal`, atômica como `fn_configurar_pre_go_live_canal` (não sobrescreve o resto do `metadata`) e só para a `service_role`. O portão compara com `contacts.source_metadata.instagram.usuario`. No `baseline.sql`, a função entra no fim. Idempotente.

create or replace function public.fn_configurar_handles_de_teste_canal(
  p_org uuid,
  p_canal uuid,
  p_handles text[]
)
returns integer
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_linhas integer;
begin
  if p_handles is null or exists (
    select 1
      from unnest(p_handles) as h(handle)
     where handle is null or handle !~ '^[a-z0-9._]{1,30}$'
  ) then
    raise exception 'lista de @ de teste inválida' using errcode = '22023';
  end if;

  update public.channel_sessions
     set metadata = jsonb_set(coalesce(metadata, '{}'::jsonb), '{ai_test_handles}', to_jsonb(p_handles), true)
   where organization_id = p_org
     and id = p_canal
     and archived_at is null;

  get diagnostics v_linhas = row_count;
  return v_linhas;
end;
$$;

revoke execute on function public.fn_configurar_handles_de_teste_canal(uuid, uuid, text[])
  from public, anon, authenticated;
grant execute on function public.fn_configurar_handles_de_teste_canal(uuid, uuid, text[])
  to service_role;

notify pgrst, 'reload schema';
