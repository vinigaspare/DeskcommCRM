-- manifest: O external_id do webhook de entrada passa a ser único por fonte (organização, fonte e id), para duas integrações da mesma empresa não disputarem o mesmo card; as outras origens mantêm o índice de sempre com o mesmo nome, o card de webhook sem fonte fica sem único (apagar fonte não pode falhar) e a repetição de um clone sem o índice antigo perde só o external_id. Idempotente.
-- ---- external_id do webhook de entrada por fonte (migration 9967) ----
--
-- O `external_id` que uma integração manda no webhook de entrada é a chave de
-- reenvio DAQUELA fonte. O índice único era por organização, `source` e
-- `external_id`: duas fontes da mesma empresa com o mesmo id disputavam o mesmo
-- card, e o envio de uma era tratado como reenvio do card da outra. Agora:
--
--   * `uniq_crm_leads_org_webhook_fonte_external` (organização, fonte e id) é o
--     índice do card que o webhook cria (`source = 'webhook'`, com a fonte);
--   * `uniq_crm_leads_org_source_external` continua com o NOME e a regra de
--     sempre para as outras origens (o clone de negócio e a criação pela API
--     contam com ele), mas deixa o `source = 'webhook'` de fora;
--   * o card de webhook SEM fonte (anterior à 0683, ou de fonte apagada, porque
--     `webhook_source_id` é `on delete set null`) não tem índice único: a rota
--     nunca cria card assim, e um único ali faria o apagar de uma fonte falhar
--     quando duas fontes apagadas tivessem usado o mesmo id. Ele ganha um índice
--     comum, para a busca do legado na rota.
--
-- Os dados que o índice antigo garantia já cumprem os dois únicos novos. O
-- clone em que o índice antigo nunca chegou a existir (dado repetido) tem a
-- repetição corrigida antes: a linha mais antiga fica com o id, as outras
-- perdem só o `external_id` (o card continua inteiro).
do $$
begin
  if exists (
    select 1 from pg_indexes
     where schemaname = 'public'
       and indexname = 'uniq_crm_leads_org_source_external'
       and indexdef not like '%webhook%'
  ) then
    drop index public.uniq_crm_leads_org_source_external;
  end if;
end $$;

with repetidos as (
  select id,
         row_number() over (partition by organization_id, webhook_source_id, external_id order by created_at, id) as n
    from public.crm_leads
   where source = 'webhook' and external_id is not null and webhook_source_id is not null
)
update public.crm_leads l
   set external_id = null
  from repetidos r
 where r.id = l.id and r.n > 1;

with repetidos as (
  select id,
         row_number() over (partition by organization_id, source, external_id order by created_at, id) as n
    from public.crm_leads
   where source <> 'webhook' and external_id is not null
)
update public.crm_leads l
   set external_id = null
  from repetidos r
 where r.id = l.id and r.n > 1;

create unique index if not exists uniq_crm_leads_org_webhook_fonte_external
  on public.crm_leads (organization_id, webhook_source_id, external_id)
  where source = 'webhook' and external_id is not null and webhook_source_id is not null;

create unique index if not exists uniq_crm_leads_org_source_external
  on public.crm_leads (organization_id, source, external_id)
  where external_id is not null and source <> 'webhook';

create index if not exists crm_leads_webhook_sem_fonte_external_idx
  on public.crm_leads (organization_id, external_id)
  where source = 'webhook' and external_id is not null and webhook_source_id is null;

comment on index public.uniq_crm_leads_org_webhook_fonte_external is
  'Reenvio idempotente do webhook de entrada: o external_id é de cada fonte (migration 9967).';
comment on index public.uniq_crm_leads_org_source_external is
  'external_id único por organização e origem, fora do webhook de entrada (que é por fonte, migration 9967).';

notify pgrst, 'reload schema';
-- ---- fim: external_id do webhook de entrada por fonte (migration 9967) ----
