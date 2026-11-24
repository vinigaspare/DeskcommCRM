-- manifest: A policy `crm_leads_select` passa a avaliar o escopo de leitura do negócio UMA VEZ por consulta (`fn_lead_scope()`) em vez de chamar `fn_can_view_lead` em cada linha: contar e paginar as colunas do quadro de um funil com 17 mil negócios deixa de custar milissegundos por linha no RLS (mesma forma da 0726 para conversas)

-- ---- escopo do negócio avaliado uma vez por consulta (migration 9975) ----
--
-- Cria função: entra ANTES da VARREDURA anon. Só toca `crm_leads`, que nasce no
-- corpo do dump, e lê `organizations`/`fn_user_org_ids()`/`fn_user_role_in_org()`.
--
-- O defeito: `crm_leads_select` chamava `fn_can_view_lead(organization_id,
-- owner_user_id)` em TODA linha candidata. A função é `security definer` com
-- `search_path` fixo (não é embutida) e refaz `fn_is_platform_admin()` e até duas
-- vezes `fn_user_role_in_org()`. A migration 0739 já registrava 3 a 7 ms por
-- linha numa instalação real, e é por isso que a Lista do funil não conta nada.
-- O quadro por coluna precisa do TOTAL exato de cada etapa: num funil de 17.669
-- negócios, contar pela regra por linha passa de dezenas de segundos.
--
-- O conserto é o da 0726 (`conversations_select`): o que depende só da SESSÃO
-- (papel, modo de visibilidade, plataforma) sai do caminho por linha e vira
-- conjunto calculado uma vez; a linha só é comparada com ele. A escada é a mesma
-- de `fn_can_view_lead`, que continua intacta e segue sendo usada pelas policies
-- de escrita de `crm_leads` e pelas tabelas filhas (atividades, vínculos, etc.).
-- O invariante `tests/invariants/escopo-do-negocio-avaliado-uma-vez.test.ts`
-- compara, pessoa por pessoa, o que a policy devolve com o que a função devolve:
-- se as duas escadas divergirem um dia, ele fica vermelho.
--
-- `fn_lead_scope()` e não `fn_conversation_scope()`: hoje as duas escadas são
-- iguais, mas são regras de tabelas diferentes, e mudar a visibilidade da
-- conversa não pode mudar em silêncio quem vê o negócio.
create or replace function public.fn_lead_scope()
returns table (organization_id uuid, org_wide_read boolean, sees_unassigned boolean)
language sql stable security definer
set search_path = public
as $$
  select o.organization_id,
         public.fn_user_role_in_org(o.organization_id) in ('viewer','manager','admin')
           or coalesce((select z.settings->>'visibility_mode' from public.organizations z
                        where z.id = o.organization_id), 'own_and_unassigned') = 'all',
         coalesce((select z.settings->>'visibility_mode' from public.organizations z
                   where z.id = o.organization_id), 'own_and_unassigned') = 'own_and_unassigned'
  from public.fn_user_org_ids() as o(organization_id);
$$;

revoke all on function public.fn_lead_scope() from public, anon;
grant execute on function public.fn_lead_scope() to authenticated, service_role;

-- Só a policy de LEITURA muda. INSERT/UPDATE/DELETE tocam uma linha por vez e
-- seguem com `fn_can_view_lead`, como estavam.
drop policy if exists "crm_leads_select" on public.crm_leads;
create policy "crm_leads_select" on public.crm_leads
  for select using (
    (select public.fn_is_platform_admin())
    or organization_id in (
         select s.organization_id from public.fn_lead_scope() s where s.org_wide_read
       )
    or (
         owner_user_id = (select auth.uid())
         and organization_id in (select s.organization_id from public.fn_lead_scope() s)
       )
    or (
         owner_user_id is null
         and organization_id in (
              select s.organization_id from public.fn_lead_scope() s where s.sees_unassigned
            )
       )
  );

-- ---- fim: escopo do negócio avaliado uma vez por consulta (migration 9975) ----
