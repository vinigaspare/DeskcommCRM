-- manifest: A sessão só grava o nome derivado do endpoint do tronco SIP (org-<uuid>-trunk-endpoint), e as linhas gravadas com outro nome voltam ao derivado; e a rodada de campanhas escolhe a vez repartida entre as empresas, com rodízio por minuto, para nenhuma empresa ficar sem avançar atrás das campanhas mais antigas de outras. Idempotente.
-- ---- tronco derivado e a vez das campanhas (migration 9957) ----
--
-- 1. O nome do endpoint do tronco SIP. A tela de Trunk SIP grava sempre o nome
-- derivado da organização, `org-<uuid>-trunk-endpoint`, que é a seção que ela
-- manda colar no pjsip.conf do Asterisk, compartilhado entre as empresas da
-- instalação. A policy de escrita dá ao admin todas as colunas da própria linha
-- pela REST, então o nome derivado era garantido só pela rota. O app passa a
-- discar sempre pelo derivado, sem ler a coluna; aqui o banco recusa que a sessão
-- grave outro nome, e as linhas que já têm outro voltam ao derivado (a tela
-- mostra a coluna no bloco do pjsip.conf). O nome nunca foi digitável pela tela.
--
-- `current_user`, e não `auth.uid()`, como na 9947: a chave de serviço e as
-- funções `security definer` seguem passando.
update public.voip_trunk_settings
   set endpoint_name = 'org-' || organization_id::text || '-trunk-endpoint'
 where endpoint_name is distinct from 'org-' || organization_id::text || '-trunk-endpoint';

create or replace function public.fn_endpoint_do_tronco_derivado()
returns trigger language plpgsql security invoker set search_path = '' as $$
begin
  if current_user not in ('authenticated', 'anon') then return new; end if;
  if (tg_op = 'INSERT'
      or new.endpoint_name is distinct from old.endpoint_name
      or new.organization_id is distinct from old.organization_id)
     and new.endpoint_name is distinct from 'org-' || new.organization_id::text || '-trunk-endpoint' then
    raise exception 'endpoint_do_tronco_derivado' using errcode = '42501';
  end if;
  return new;
end $$;
revoke execute on function public.fn_endpoint_do_tronco_derivado() from public, anon, authenticated;
drop trigger if exists trg_endpoint_do_tronco_derivado on public.voip_trunk_settings;
create trigger trg_endpoint_do_tronco_derivado
  before insert or update on public.voip_trunk_settings
  for each row execute function public.fn_endpoint_do_tronco_derivado();

-- 2. A vez das campanhas na rodada de um minuto. A rodada lia as 30 campanhas em
-- andamento mais antigas da instalação inteira, e campanha que espera o próprio
-- ritmo (janela de horário, teto do dia) continua em andamento e na janela: com
-- 30 delas paradas no ritmo, as campanhas iniciadas depois, de qualquer empresa,
-- não eram avaliadas. A escolha passa a ser repartida: a primeira campanha de
-- cada empresa, depois a segunda de cada uma, e assim por diante, sempre na ordem
-- de início dentro da empresa (a mais antiga do número segue com a vez). A ordem
-- entre as empresas gira a cada minuto (`p_vez`), para que o teto de números por
-- rodada não deixe sempre as mesmas empresas por último. Só empresa operante
-- (`status = 'active'`, a régua de `fn_org_operante`) entra.
create or replace function public.fn_campanhas_da_rodada(p_teto integer, p_vez bigint default 0)
returns table (campaign_id uuid)
language sql
stable
security invoker
set search_path = ''
as $$
  with em_andamento as (
    select c.id, c.organization_id, c.started_at,
           row_number() over (partition by c.organization_id
                              order by c.started_at asc nulls last, c.id) as vez_na_empresa
      from public.campaigns c
     where c.status = 'running'
       and exists (select 1 from public.organizations o
                    where o.id = c.organization_id and o.status = 'active')
  ),
  empresas as (
    select organization_id,
           row_number() over (order by min(started_at) asc nulls last, organization_id) - 1 as posicao,
           count(*) over () as quantas
      from em_andamento
     group by organization_id
  )
  select e.id
    from em_andamento e
    join empresas p on p.organization_id = e.organization_id
   where e.vez_na_empresa <= greatest(coalesce(p_teto, 1), 1)
   order by e.vez_na_empresa,
            (p.posicao + p.quantas - mod(abs(coalesce(p_vez, 0)), p.quantas)) % p.quantas,
            e.id
   limit greatest(coalesce(p_teto, 1), 1);
$$;
revoke execute on function public.fn_campanhas_da_rodada(integer, bigint) from public, anon, authenticated;
grant execute on function public.fn_campanhas_da_rodada(integer, bigint) to service_role;

notify pgrst, 'reload schema';
-- ---- fim: tronco derivado e a vez das campanhas (migration 9957) ----
