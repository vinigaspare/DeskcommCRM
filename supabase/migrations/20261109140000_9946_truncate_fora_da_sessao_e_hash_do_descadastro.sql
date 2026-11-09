-- manifest: Resíduos da auditoria de 04/11/2026: nenhuma tabela de public dá TRUNCATE a anon nem a authenticated (TRUNCATE não passa pela RLS), e tabela nova também não nasce com ele; a lista de descadastro de e-mail aceita o hash com chave da instalação (h1:), que o código passa a gravar. Idempotente.
-- ---- TRUNCATE fora da sessão e hash do descadastro (migration 9946) ----
--
-- 1. TRUNCATE apaga a tabela inteira sem passar pela RLS: com ele, uma sessão de
--    qualquer empresa esvaziava a tabela de todas. Nenhum caminho do produto o usa
--    pela anon key nem pela sessão. O default ACL de tabelas do Supabase concede tudo
--    a anon e authenticated, e o GRANT enumerado do dump só acrescenta: só o revoke
--    explícito tira. A varredura roda a cada aplicação do baseline, então cura também
--    a tabela que um módulo criou depois. O service_role segue com o dele, que é do
--    servidor (o contrato de idempotency_keys depende disso).
do $$
declare
  t record;
begin
  if to_regrole('anon') is null or to_regrole('authenticated') is null then
    return;
  end if;
  for t in
    select c.oid::regclass as rel
      from pg_class c
     where c.relnamespace = 'public'::regnamespace
       and c.relkind in ('r', 'p')
       and (has_table_privilege('anon', c.oid, 'TRUNCATE')
            or has_table_privilege('authenticated', c.oid, 'TRUNCATE'))
  loop
    execute format('revoke truncate on table %s from public, anon, authenticated', t.rel);
  end loop;
end $$;

-- 2. A tabela criada depois não nasce com TRUNCATE para a sessão. O default ACL é do
--    papel que cria; onde quem aplica não pode mexer no dele, a varredura acima segue
--    curando a cada atualização.
do $$
begin
  if to_regrole('anon') is null or to_regrole('authenticated') is null then
    return;
  end if;
  alter default privileges for role postgres in schema public
    revoke truncate on tables from public, anon, authenticated;
exception
  when insufficient_privilege then
    raise notice 'default ACL de tabelas mantido: sem permissão para alterar o do papel postgres';
end $$;

-- 3. O hash do descadastro de e-mail passa a ser HMAC-SHA256 com chave derivada da
--    chave da instalação, sobre `organização|e-mail em minúsculas e sem espaços`, com
--    o prefixo `h1:` (lib/email-marketing/descadastro.ts). O SHA-256 puro de antes
--    segue aceito, e o worker o regrava quando um contato da empresa tem o e-mail.
alter table public.email_descadastros drop constraint if exists email_descadastros_hash_formato;
alter table public.email_descadastros
  add constraint email_descadastros_hash_formato check (email_hash ~ '^(h1:)?[0-9a-f]{64}$');

comment on column public.email_descadastros.email_hash is
  'h1: + HMAC-SHA256(chave derivada da chave da instalação, propósito email_descadastros.email_hash) de organização|e-mail normalizado; o formato antigo, SHA-256 puro do e-mail, segue aceito até o worker regravar.';
-- ---- fim: TRUNCATE fora da sessão e hash do descadastro (migration 9946) ----
