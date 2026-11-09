-- manifest: A sessão não troca o endereço nem o caminho guardado da mídia de uma mensagem e não grava mensagem recebida com endereço de mídia: os dois só mudam pelo servidor, que é quem baixa e guarda a mídia do canal. Idempotente.
-- ---- mídia da mensagem só pelo servidor (migration 9947) ----
--
-- `media_url` e `media_storage_path` decidem de onde o servidor baixa a mídia
-- (com a credencial do canal) e qual objeto do Storage ele assina. Quem grava a
-- mídia recebida é a ingestão do canal e o worker de persistência, pelo
-- servidor; a tela nunca troca essas colunas de uma mensagem que já existe. A
-- mensagem enviada pela tela continua nascendo com a mídia que a rota validou.
--
-- `current_user`, e não `auth.uid()`: as funções `security definer` que limpam
-- a mídia (anonimização, poda por retenção) rodam como dono e passam; testar
-- `auth.uid()` não separaria os dois caminhos.
create or replace function public.fn_midia_da_mensagem_so_pelo_servidor()
returns trigger language plpgsql security invoker set search_path = '' as $$
begin
  if current_user not in ('authenticated', 'anon') then return new; end if;
  if tg_op = 'INSERT' then
    if new.direction = 'inbound' and new.media_url is not null then
      raise exception 'midia_da_mensagem_so_pelo_servidor' using errcode = '42501';
    end if;
  elsif new.media_url is distinct from old.media_url
        or new.media_storage_path is distinct from old.media_storage_path then
    raise exception 'midia_da_mensagem_so_pelo_servidor' using errcode = '42501';
  end if;
  return new;
end $$;
revoke execute on function public.fn_midia_da_mensagem_so_pelo_servidor() from public, anon, authenticated;
drop trigger if exists trg_midia_da_mensagem_so_pelo_servidor on public.messages;
create trigger trg_midia_da_mensagem_so_pelo_servidor
  before insert or update on public.messages
  for each row execute function public.fn_midia_da_mensagem_so_pelo_servidor();
-- ---- fim: mídia da mensagem só pelo servidor (migration 9947) ----
