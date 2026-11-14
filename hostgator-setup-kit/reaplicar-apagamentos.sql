-- /*apagamentos-reaplicar*/
-- Reaplica, no banco que acabou de voltar de um backup, os apagamentos a pedido
-- (LGPD) que o banco anterior tinha e o backup não tem. Rodado pelo restore.sh
-- (hostgator-setup-kit/restore.sh), pela mesma conta do restore, DEPOIS de o
-- baseline ser reaplicado: a anonimização que roda aqui é a da versão instalada.
--
-- A lista vem do banco anterior e foi carregada pelo restore.sh no esquema
-- `deskcomm_restauracao`, dentro deste mesmo banco (nada é guardado fora dele):
--   contatos(id, organization_id, is_anonymized) .. todo contato do banco anterior
--   marcas(...) ................................... lgpd_marcas_de_apagamento dele
--
-- Quem volta a ser anonimizado:
--   1. o contato que o banco anterior tinha anonimizado e o backup traz inteiro;
--   2. o contato que o banco anterior nem tem mais e que casa com uma marca de
--      apagamento (mesmo telefone ou lid de quem pediu para sair).
-- Contato que existe no banco anterior SEM anonimizar não é tocado, mesmo que
-- o telefone case com uma marca: ali ele está vivo, e o restore não pode apagar
-- mais do que o banco anterior apagou.
--
-- A anonimização é a do produto, `fn_lgpd_cascade_redact_contact`, a mesma que o
-- pedido de apagamento usa. Ela enfileira a mídia para remoção, deixa a marca de
-- apagamento e grava `lgpd.redact_executed` na auditoria, um contato por vez.
-- O que só o servidor do app faz depois dela (o resto dos passos da redação)
-- quem completa é o cron diário de retenção, que varre todo contato anonimizado.

-- Recriada a cada rodada, mesmo numa sessão reaproveitada.
drop table if exists pg_temp._apagamentos_reaplicados;
create temp table _apagamentos_reaplicados (
  organization_id uuid,
  contact_id uuid,
  motivo text,
  ok boolean,
  erro text
);

do $$
declare
  r record;
begin
  if to_regclass('deskcomm_restauracao.contatos') is null
     or to_regclass('deskcomm_restauracao.marcas') is null then
    raise exception 'a lista de apagamentos do banco anterior não foi carregada';
  end if;
  if to_regprocedure('public.fn_lgpd_cascade_redact_contact(uuid,uuid,uuid)') is null
     or to_regprocedure('public.fn_titular_apagado_a_pedido(uuid,text,text)') is null
     or to_regclass('public.lgpd_marcas_de_apagamento') is null then
    raise exception 'o banco restaurado não tem a anonimização desta versão: reaplique o baseline e rode de novo';
  end if;

  -- As marcas do banco anterior voltam primeiro: além de decidir o passo 2,
  -- são elas que impedem a importação do histórico do WhatsApp de trazer de
  -- volta quem pediu para sair depois do backup.
  insert into public.lgpd_marcas_de_apagamento
    (id, organization_id, sal, marca_telefone, marca_lid, created_at)
  select m.id, m.organization_id, m.sal, m.marca_telefone, m.marca_lid, m.created_at
    from deskcomm_restauracao.marcas m
   where exists (select 1 from public.organizations o where o.id = m.organization_id)
  on conflict (id) do nothing;

  for r in
    select c.organization_id, c.id,
           case when a.id is not null then 'anonimizado_no_anterior'
                else 'marca_de_apagamento' end as motivo
      from public.contacts c
      left join deskcomm_restauracao.contatos a
        on a.id = c.id
       and a.organization_id = c.organization_id
       and a.is_anonymized
     where not c.is_anonymized
       and (
         a.id is not null
         or (
           not exists (select 1 from deskcomm_restauracao.contatos o where o.id = c.id)
           and public.fn_titular_apagado_a_pedido(c.organization_id, c.phone_number, c.wa_lid)
         )
       )
     order by c.organization_id, c.id
  loop
    -- Um contato que falha não segura os outros: a falha volta nomeada (só
    -- ids e o código do erro, nada do titular) e o restore.sh sai com erro.
    begin
      perform public.fn_lgpd_cascade_redact_contact(r.organization_id, r.id, null);
      insert into _apagamentos_reaplicados values (r.organization_id, r.id, r.motivo, true, null);
    exception when others then
      insert into _apagamentos_reaplicados values (r.organization_id, r.id, r.motivo, false, sqlstate);
    end;
  end loop;
end $$;

select 'reaplicados|' || count(*) filter (where ok) from _apagamentos_reaplicados;
select 'falha|' || organization_id || '|' || contact_id || '|' || erro
  from _apagamentos_reaplicados
 where not ok
 order by 1;
