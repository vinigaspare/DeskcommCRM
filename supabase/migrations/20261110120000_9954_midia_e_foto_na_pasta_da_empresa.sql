-- manifest: A sessão não troca o sentido, o canal nem o tipo de arquivo de uma mensagem que já existe, além do endereço e do caminho da mídia que a 9947 já travava; e só grava a foto do contato com caminho dentro da pasta da própria empresa. Quem baixa e assina mídia com a chave de serviço decide pelo que a linha diz, e essas colunas eram regraváveis pela tela. Idempotente.
-- ---- mídia e foto na pasta da empresa (migration 9954) ----
--
-- Mensagem: `direction`, `channel_session_id` e `media_mime` decidem qual
-- mensagem é a última recebida do turno, por qual canal ela chegou e se o
-- arquivo vai como imagem ou documento para o modelo. Quem grava as três é a
-- ingestão do canal, pelo servidor; nenhuma tela as troca numa mensagem que
-- já existe. A mensagem enviada pela tela continua nascendo com elas.
--
-- Foto do contato: `avatar_storage_path` é assinado com a chave de serviço,
-- que ignora a RLS do Storage. Quem grava é o cron de fotos, pelo servidor, na
-- forma `{org}/avatars/{contato}.jpg`. A sessão só pode gravar caminho dentro
-- da pasta da empresa da linha, com a mesma régua de
-- `isMediaPathInOrganization` (lib/messaging/media/upload-validation.ts):
-- primeiro segmento igual à empresa, ao menos dois segmentos, nenhum segmento
-- vazio, `.` ou `..`, e nada de `%`, `\`, `?`, `#`, caractere de controle ou
-- espaço no fim. Limpar a foto (nulo) segue livre.
--
-- `current_user`, e não `auth.uid()`: as funções `security definer` que
-- limpam a mídia e a foto (anonimização, poda por retenção) rodam como dono e
-- passam.
create or replace function public.fn_midia_da_mensagem_so_pelo_servidor()
returns trigger language plpgsql security invoker set search_path = '' as $$
begin
  if current_user not in ('authenticated', 'anon') then return new; end if;
  if tg_op = 'INSERT' then
    if new.direction = 'inbound' and new.media_url is not null then
      raise exception 'midia_da_mensagem_so_pelo_servidor' using errcode = '42501';
    end if;
  elsif new.media_url is distinct from old.media_url
        or new.media_storage_path is distinct from old.media_storage_path
        or new.direction is distinct from old.direction
        or new.channel_session_id is distinct from old.channel_session_id
        or new.media_mime is distinct from old.media_mime then
    raise exception 'midia_da_mensagem_so_pelo_servidor' using errcode = '42501';
  end if;
  return new;
end $$;
revoke execute on function public.fn_midia_da_mensagem_so_pelo_servidor() from public, anon, authenticated;
drop trigger if exists trg_midia_da_mensagem_so_pelo_servidor on public.messages;
create trigger trg_midia_da_mensagem_so_pelo_servidor
  before insert or update on public.messages
  for each row execute function public.fn_midia_da_mensagem_so_pelo_servidor();

create or replace function public.fn_foto_do_contato_na_pasta_da_empresa()
returns trigger language plpgsql security invoker set search_path = '' as $$
declare
  v_caminho text := new.avatar_storage_path;
begin
  if current_user not in ('authenticated', 'anon') then return new; end if;
  if v_caminho is null then return new; end if;
  if tg_op = 'UPDATE'
     and v_caminho is not distinct from old.avatar_storage_path
     and new.organization_id is not distinct from old.organization_id then
    return new;
  end if;
  if split_part(v_caminho, '/', 1) is distinct from new.organization_id::text
     or strpos(v_caminho, '/') = 0
     or v_caminho ~ '[%\\?#[:cntrl:]]'
     or right(v_caminho, 1) = ' '
     or exists (
       select 1 from unnest(string_to_array(v_caminho, '/')) as s(segmento)
        where s.segmento in ('', '.', '..')
     ) then
    raise exception 'foto_do_contato_fora_da_pasta_da_empresa' using errcode = '42501';
  end if;
  return new;
end $$;
revoke execute on function public.fn_foto_do_contato_na_pasta_da_empresa() from public, anon, authenticated;
drop trigger if exists trg_foto_do_contato_na_pasta_da_empresa on public.contacts;
create trigger trg_foto_do_contato_na_pasta_da_empresa
  before insert or update on public.contacts
  for each row execute function public.fn_foto_do_contato_na_pasta_da_empresa();
-- ---- fim: mídia e foto na pasta da empresa (migration 9954) ----
