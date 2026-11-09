-- manifest: Canal de e-mail: o pedido de parar de um remetente cujo domínio não passou na verificação do servidor que recebeu para só o e-mail daquela conversa (conversations.email_parado_em, que só o servidor grava e limpa), sem bloquear a ficha nem encerrar negócio. Idempotente.
-- ---- e-mail: remetente sem prova de domínio (migration 9952) ----
--
-- O e-mail que chega sem SPF, DKIM ou DMARC aprovados pelo servidor que o
-- recebeu não prova que veio de quem diz o From. Ele entra na ficha do endereço,
-- mas o pedido de parar dele não grava `contacts.is_blocked`, não encerra negócio
-- nem demanda: para só o e-mail desta conversa. Com a marca, a mensagem que
-- chega fica gravada sem efeito e o envio recusa responder por esta conversa
-- (lib/channels/email/parada.ts). Quem gerencia reabre pela Inbox.
alter table public.conversations add column if not exists email_parado_em timestamptz;

comment on column public.conversations.email_parado_em is
  'Quando o e-mail desta conversa parou a pedido de um remetente sem prova de domínio (SPF, DKIM ou DMARC sem pass). Vale só para esta conversa de e-mail, não grava is_blocked.';

-- Só o servidor grava e limpa a parada. Quem para é a leitura da caixa; quem
-- reabre é a rota `parada-do-email`, que exige gerente ou admin e então usa o
-- admin client. A sessão (`authenticated`, `anon`) pode atualizar a conversa
-- como sempre, mas não muda esta coluna: sem isto, um atendente limparia a
-- parada pela REST sem passar pelo papel que a rota exige. Mesmo molde da 9947:
-- `current_user`, e não `auth.uid()`, para as funções `security definer` (que
-- rodam como dono) seguirem passando.
create or replace function public.fn_email_parado_so_pelo_servidor()
returns trigger language plpgsql security invoker set search_path = '' as $$
begin
  if current_user not in ('authenticated', 'anon') then return new; end if;
  if tg_op = 'INSERT' then
    if new.email_parado_em is not null then
      raise exception 'email_parado_so_pelo_servidor' using errcode = '42501';
    end if;
  elsif new.email_parado_em is distinct from old.email_parado_em then
    raise exception 'email_parado_so_pelo_servidor' using errcode = '42501';
  end if;
  return new;
end $$;
revoke execute on function public.fn_email_parado_so_pelo_servidor() from public, anon, authenticated;
drop trigger if exists trg_email_parado_so_pelo_servidor on public.conversations;
create trigger trg_email_parado_so_pelo_servidor
  before insert or update on public.conversations
  for each row execute function public.fn_email_parado_so_pelo_servidor();
-- ---- fim: e-mail: remetente sem prova de domínio (migration 9952) ----
