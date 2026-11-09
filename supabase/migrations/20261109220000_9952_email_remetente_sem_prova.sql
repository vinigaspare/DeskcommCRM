-- manifest: Canal de e-mail: o pedido de parar de um remetente cujo domínio não passou na verificação do servidor que recebeu para só o e-mail daquela conversa (conversations.email_parado_em), sem bloquear a ficha nem encerrar negócio. Idempotente.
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
-- ---- fim: e-mail: remetente sem prova de domínio (migration 9952) ----
