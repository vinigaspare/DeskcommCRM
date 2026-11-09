-- manifest: Chat do site: o visitante que chega a uma ficha que já existia (o formulário não prova a posse do telefone nem do e-mail) fica marcado, só vê as mensagens criadas a partir do segredo dele, e o pedido de parar dele para só o chat do site daquele contato. Idempotente.
-- ---- chat do site: visitante sem prova de posse (migration 9949) ----
--
-- 1. `ficha_existente`: o visitante chegou a uma ficha que já existia. O widget
--    dele só mostra as mensagens criadas a partir de `created_at` (o instante do
--    segredo), nada do histórico anterior. A ficha nascida do próprio visitante
--    fica `false` e segue vendo a conversa inteira, como antes.
--    As linhas que já existiam ganham a marca quando a ficha é mais velha que o
--    segredo (a ficha que o formulário cria nasce no mesmo instante da linha).
--    O preenchimento roda uma vez só, quando a coluna nasce.
do $$
begin
  if not exists (
    select 1 from information_schema.columns
     where table_schema = 'public' and table_name = 'site_chat_visitors' and column_name = 'ficha_existente'
  ) then
    alter table public.site_chat_visitors add column ficha_existente boolean not null default false;
    update public.site_chat_visitors v set ficha_existente = true
      from public.contacts c
     where c.id = v.contact_id
       and c.organization_id = v.organization_id
       and c.created_at < v.created_at - interval '1 minute';
  end if;
end $$;

-- 2. `parado_em`: o pedido de parar de um visitante sem prova vale só para o chat
--    do site daquele contato. Não grava `contacts.is_blocked`, não encerra negócio
--    nem demanda; o formulário recusa abrir o chat de novo e o envio recusa
--    responder na conversa do site (lib/channels/site/parada.ts).
alter table public.site_chat_visitors add column if not exists parado_em timestamptz;

create index if not exists site_chat_visitors_parado_idx
  on public.site_chat_visitors (organization_id, channel_session_id, contact_id)
  where parado_em is not null;

comment on column public.site_chat_visitors.ficha_existente is
  'O visitante chegou a uma ficha que já existia, sem prova de posse: o widget só mostra mensagens criadas a partir de created_at, e o pedido de parar dele para só o chat do site (parado_em).';
comment on column public.site_chat_visitors.parado_em is
  'Quando o chat do site desta conversa parou a pedido de um visitante sem prova de posse. Vale para o contato no canal do site, não grava is_blocked.';
-- ---- fim: chat do site: visitante sem prova de posse (migration 9949) ----
