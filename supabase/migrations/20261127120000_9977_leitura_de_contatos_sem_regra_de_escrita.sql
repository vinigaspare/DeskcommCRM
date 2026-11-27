-- manifest: A leitura de `contacts` deixa de pagar a regra de escrita: `tenant_isolation_contacts_write` (for all) vira insert/update/delete com as MESMAS expressões, e o quadro do funil (`fn_quadro_do_funil`) só procura o telefone do contato quando há busca. Antes, cada card de uma coluna grande avaliava `fn_role_at_least` numa linha de `contacts` (~0,2 ms por card no pg15, 8 s ou mais no crm-teste): os 5 maiores funis de uma conta de 42 mil negócios não abriam (statement timeout)

-- ---- leitura de contatos sem a regra de escrita (migration 9977) ----
--
-- O defeito, medido em 27/11/2026: no crm-teste, os funis de 3.050 a 17.704
-- negócios respondiam "canceling statement due to statement timeout" (8 s do
-- papel `authenticated`), inclusive o "Carregar mais" de UMA coluna de 9 mil
-- cards. A mesma `fn_quadro_do_funil` como `postgres` (sem RLS) montava o funil de
-- 17.704 em 0,96 s. Reproduzido no pg15 com uma coluna de 9.325 negócios com
-- contato: 1.038 ms como `authenticated`, 36 ms sem RLS. O plano (auto_explain):
--
--   CTE filtrados -> Nested Loop Left Join (actual time=1.401..1021.247 rows=4951)
--     -> Index Scan using uq_contacts_org_id on contacts c_2
--          (actual time=0.201..0.201 rows=1 loops=4951)
--          Filter: (... ((hashed SubPlan) AND fn_role_at_least(organization_id, 'agent'))
--                   OR fn_is_platform_admin_full() OR (hashed SubPlan) OR fn_is_platform_admin())
--
-- Duas causas, as duas consertadas aqui:
--
-- 1. `tenant_isolation_contacts_write` é `for all`, e `for all` vale também para
--    SELECT: o Postgres junta as permissivas por OR e avaliava a regra de escrita
--    (com `fn_role_at_least`, `security definer`, que não se expande) ANTES da de
--    leitura, em cada contato lido. É o defeito da 0553 (catálogo) e da 0752
--    (`channel_sessions`), e o conserto é o mesmo: a regra vira três (insert,
--    update, delete) com as MESMAS expressões da 9928. Quem LÊ segue sendo
--    `tenant_isolation_contacts_read`, que já cobre tudo o que a de escrita
--    liberava (membro com papel >= agent é membro; `fn_is_platform_admin_full()`
--    implica `fn_is_platform_admin()`): a leitura não muda para ninguém. Quem
--    ESCREVE segue precisando ser agent+ da organização ou platform admin full.
--
-- 2. `fn_quadro_do_funil` procurava o telefone do contato de cada card (o
--    `left join lateral` da busca) mesmo sem busca: a condição era
--    `par.busca is not null`, coluna de CTE, que o planejador não sabe ser
--    constante. Agora é `nullif(p_filtros->>'busca', '') is not null`, parâmetro
--    da função, que vira One-Time Filter: sem busca, `contacts` nem é lido.
--    O resto do corpo é o da 9976, sem mudança.
--
-- Gate: `tests/invariants/leitura-de-contatos-nao-avalia-a-regra-de-escrita.test.ts`.

drop policy if exists "tenant_isolation_contacts_write" on public.contacts;
drop policy if exists "tenant_isolation_contacts_insert" on public.contacts;
drop policy if exists "tenant_isolation_contacts_update" on public.contacts;
drop policy if exists "tenant_isolation_contacts_delete" on public.contacts;

create policy "tenant_isolation_contacts_insert" on public.contacts
  for insert with check (
    (organization_id in (select public.fn_user_org_ids())
      and public.fn_role_at_least(organization_id, 'agent'))
    or public.fn_is_platform_admin_full()
  );
create policy "tenant_isolation_contacts_update" on public.contacts
  for update using (
    (organization_id in (select public.fn_user_org_ids())
      and public.fn_role_at_least(organization_id, 'agent'))
    or public.fn_is_platform_admin_full()
  ) with check (
    (organization_id in (select public.fn_user_org_ids())
      and public.fn_role_at_least(organization_id, 'agent'))
    or public.fn_is_platform_admin_full()
  );
create policy "tenant_isolation_contacts_delete" on public.contacts
  for delete using (
    (organization_id in (select public.fn_user_org_ids())
      and public.fn_role_at_least(organization_id, 'agent'))
    or public.fn_is_platform_admin_full()
  );

-- O quadro: corpo da 9976 com a busca do telefone condicionada ao parâmetro.
create or replace function public.fn_quadro_do_funil(
  p_pipeline_id uuid,
  p_filtros jsonb default '{}'::jsonb,
  p_contatos_ocultos uuid[] default '{}'::uuid[],
  p_encerrados_desde timestamptz default null,
  p_parado_antes timestamptz default null,
  p_etapa uuid default null,
  p_offset integer default 0,
  p_limite integer default 50,
  p_limites jsonb default null,
  p_lead uuid default null,
  p_limite_total integer default null
) returns jsonb
language sql stable
set search_path = public
as $$
  with
  par as (
    select
      nullif(p_filtros->>'dono_usuario', '')::uuid as dono_usuario,
      nullif(p_filtros->>'dono_agente', '')::uuid as dono_agente,
      coalesce((p_filtros->>'sem_dono')::boolean, false) as sem_dono,
      nullif(p_filtros->>'status', '') as status,
      nullif(p_filtros->>'motivo', '') as motivo,
      case when jsonb_typeof(p_filtros->'motivos_da_categoria') = 'array'
           then array(select jsonb_array_elements_text(p_filtros->'motivos_da_categoria'))
      end as motivos_da_categoria,
      array(
        select jsonb_array_elements_text(
          case when jsonb_typeof(p_filtros->'etiquetas') = 'array'
               then p_filtros->'etiquetas' else '[]'::jsonb end)
      ) as etiquetas,
      coalesce(p_filtros->>'modo', 'e') = 'ou' as modo_ou,
      nullif(p_filtros->>'busca', '') as busca,
      nullif(p_filtros->>'busca_digitos', '') as busca_digitos,
      nullif(p_filtros->>'atrasados_antes', '')::date as atrasados_antes,
      coalesce((p_filtros->>'parados')::boolean, false) as so_parados,
      greatest(coalesce(p_offset, 0), 0) as de,
      least(greatest(coalesce(p_limite, 50), 0), 1000) as quantos
  ),
  funil as (
    select p.id, p.organization_id from public.crm_pipelines p where p.id = p_pipeline_id
  ),
  -- As etapas VIVAS: é o que o quadro desenha. A chance de ganho segue a régua da
  -- coluna (`StageColumn`): ganho 100, perda 0, senão a calibrada, ou nada.
  etapas as (
    select s.id, s.position,
           case when s.is_won then 100 when s.is_lost then 0 else s.win_probability end as prob
      from public.crm_stages s
      join funil f on f.id = s.pipeline_id and f.organization_id = s.organization_id
     where not s.is_archived
       and (p_etapa is null or s.id = p_etapa)
  ),
  -- O funil antes da barra e antes do recorte: não arquivado e sem contato
  -- pessoal (spec 21: o card some, a linha fica). O `?lead=` sai daqui, inclusive
  -- de etapa arquivada, como saía da leitura antiga.
  todos as (
    select l.id, l.organization_id, l.stage_id, l.position_in_stage, l.status,
           l.owner_user_id, l.owner_agent_id, l.contact_id, l.tags, l.title, l.description,
           l.lost_reason, l.value_cents, l.currency, l.recurring_value_cents,
           l.expected_close_date, l.stage_changed_at, l.last_activity_at, l.closed_at
      from public.crm_leads l
      join funil f on f.id = l.pipeline_id and f.organization_id = l.organization_id
     where l.status <> 'archived'
       and (p_etapa is null or l.stage_id = p_etapa)
       and (l.contact_id is null
            or not (l.contact_id = any(coalesce(p_contatos_ocultos, '{}'::uuid[]))))
  ),
  -- O que o quadro pode mostrar: etapa viva e fora do recorte de encerrados
  -- antigos (#2995 — `recortaEncerradosAntigos`: aberto fica, encerrado sem data
  -- fica, encerrado antes do corte sai).
  base as (
    select t.*
      from todos t
      join etapas e on e.id = t.stage_id
     where p_encerrados_desde is null
        or t.status = 'open'
        or t.closed_at is null
        or t.closed_at >= p_encerrados_desde
  ),
  -- A barra de filtros (`applyFilters`), regra por regra.
  filtrados as (
    select b.*
      from base b
     cross join par
      left join lateral (
        -- O telefone do card (`anexarDadosDoContato`): o de contato anonimizado
        -- não aparece, então também não casa a busca.
        select case when coalesce(c.is_anonymized, false) then null
                    else nullif(c.phone_number, '') end as telefone
          from public.contacts c
         where nullif(p_filtros->>'busca', '') is not null
           and c.id = b.contact_id
           and c.organization_id = b.organization_id
      ) tel on true
     where (par.dono_usuario is null or b.owner_user_id = par.dono_usuario)
       and (par.dono_agente is null or b.owner_agent_id = par.dono_agente)
       -- "Sem responsável" é sem dono NENHUM: negócio de agente tem dono.
       and (not par.sem_dono or (b.owner_user_id is null and b.owner_agent_id is null))
       and (par.status is null or b.status = par.status)
       -- Motivo ou categoria de perda pedem perdas (#1537).
       and ((par.motivo is null and par.motivos_da_categoria is null) or b.status = 'lost')
       and (par.motivo is null or b.lost_reason = par.motivo)
       and (par.motivos_da_categoria is null
            or btrim(b.lost_reason) = any(par.motivos_da_categoria))
       -- "Só atrasados": aberto com a previsão antes do HOJE de quem olha (#2935).
       and (par.atrasados_antes is null
            or (b.status = 'open' and b.expected_close_date < par.atrasados_antes))
       -- "Só parados": `estaParado` (lib/nautilus/funil.ts).
       and (not par.so_parados
            or (b.status = 'open'
                and b.stage_changed_at < p_parado_antes
                and (b.last_activity_at is null or b.last_activity_at < p_parado_antes)))
       -- As TRÊS caixas de marcador (negócio, contato, conversas do contato). O E
       -- é "todas na MESMA caixa" (`cardTemTodasNaMesmaCaixa`); o OU é "alguma em
       -- qualquer caixa" (`cardTemMarcador`). A caixa da conversa é a união das
       -- etiquetas de todas as conversas do contato.
       and (cardinality(par.etiquetas) = 0
            or case when par.modo_ou then
                 b.tags && par.etiquetas
                 or exists (select 1 from public.contacts c
                             where c.id = b.contact_id and c.organization_id = b.organization_id
                               and c.tags && par.etiquetas)
                 or exists (select 1 from public.conversations cv
                             where cv.contact_id = b.contact_id
                               and cv.organization_id = b.organization_id
                               and cv.tags && par.etiquetas)
               else
                 b.tags @> par.etiquetas
                 or exists (select 1 from public.contacts c
                             where c.id = b.contact_id and c.organization_id = b.organization_id
                               and c.tags @> par.etiquetas)
                 or (b.contact_id is not null
                     and coalesce((select array_agg(t.tag)
                                     from public.conversations cv
                                    cross join lateral unnest(cv.tags) as t(tag)
                                    where cv.contact_id = b.contact_id
                                      and cv.organization_id = b.organization_id),
                                  '{}'::text[]) @> par.etiquetas)
               end)
       -- A busca: título, descrição e telefone, em minúsculas; e, quando a busca
       -- é só dígito e pontuação de telefone, pelos dígitos do telefone.
       and (par.busca is null
            or strpos(lower(coalesce(b.title, '') || ' ' || coalesce(b.description, '') || ' '
                            || coalesce(tel.telefone, '')), par.busca) > 0
            or (par.busca_digitos is not null
                and strpos(regexp_replace(coalesce(tel.telefone, ''), '\D', '', 'g'),
                           par.busca_digitos) > 0))
  ),
  contagem as (
    select f.stage_id, count(*)::bigint as total from filtrados f group by f.stage_id
  ),
  -- A soma POR MOEDA (#1531): moeda nula sai nula, e a rota a lê como a moeda
  -- padrão (`MOEDA_PADRAO`), como o card. O ponderado arredonda por negócio como
  -- `Math.round` (meio para cima).
  moedas as (
    select f.stage_id, f.currency as moeda,
           coalesce(sum(f.value_cents), 0)::bigint as soma_cents,
           count(f.value_cents)::bigint as com_valor,
           case when e.prob is null then null
                else coalesce(sum(floor(f.value_cents::numeric * e.prob / 100 + 0.5)), 0)::bigint
           end as ponderado_cents
      from filtrados f
      join etapas e on e.id = f.stage_id
     group by f.stage_id, f.currency, e.prob
  ),
  numerados as (
    select f.id, f.stage_id, f.position_in_stage,
           row_number() over (partition by f.stage_id
                              order by f.position_in_stage, f.id) as n,
           row_number() over (order by e.position, f.position_in_stage, f.id) as n_geral
      from filtrados f
      join etapas e on e.id = f.stage_id
  ),
  -- A página. Por etapa (o quadro: `p_limites` guarda quantos cada coluna já
  -- carregou, para o refetch do realtime não encolher a coluna), ou um teto
  -- único sobre o funil filtrado (`p_limite_total`, o calendário).
  pagina as (
    select n.id, n.stage_id, n.position_in_stage
      from numerados n
     cross join par
     where case
             when p_limite_total is not null then n.n_geral <= least(greatest(p_limite_total, 0), 5000)
             else n.n > par.de
                  and n.n <= par.de + least(greatest(coalesce(
                        (p_limites->>(n.stage_id::text))::integer, par.quantos), 0), 1000)
           end
  )
  select jsonb_build_object(
    'etapas', coalesce((
      select jsonb_agg(jsonb_build_object(
               'stage_id', e.id,
               'total', coalesce(ct.total, 0),
               'moedas', coalesce((
                  select jsonb_agg(jsonb_build_object(
                           'moeda', m.moeda,
                           'soma_cents', m.soma_cents,
                           'com_valor', m.com_valor,
                           'ponderado_cents', m.ponderado_cents))
                    from moedas m where m.stage_id = e.id), '[]'::jsonb),
               -- A etapa INTEIRA, sem filtro e com qualquer status: card escondido
               -- também ocupa posição.
               'primeira_posicao', (select min(x.position_in_stage) from public.crm_leads x
                                     where x.organization_id = (select organization_id from funil)
                                       and x.stage_id = e.id),
               'ultima_posicao', (select max(x.position_in_stage) from public.crm_leads x
                                   where x.organization_id = (select organization_id from funil)
                                     and x.stage_id = e.id))
             order by e.position)
        from etapas e
        left join contagem ct on ct.stage_id = e.id), '[]'::jsonb),
    'cards', coalesce((
      select jsonb_agg(jsonb_build_object(
               'id', p.id,
               'stage_id', p.stage_id,
               'posicao_seguinte', (select min(x.position_in_stage) from public.crm_leads x
                                     where x.organization_id = (select organization_id from funil)
                                       and x.stage_id = p.stage_id
                                       and x.position_in_stage > p.position_in_stage))
             order by p.stage_id, p.position_in_stage, p.id)
        from pagina p), '[]'::jsonb),
    'pedido', (
      select jsonb_build_object(
               'id', t.id,
               'stage_id', t.stage_id,
               'no_filtro', exists (select 1 from filtrados f where f.id = t.id),
               'posicao_seguinte', (select min(x.position_in_stage) from public.crm_leads x
                                     where x.organization_id = t.organization_id
                                       and x.stage_id = t.stage_id
                                       and x.position_in_stage > t.position_in_stage))
        from todos t
       where p_lead is not null and t.id = p_lead),
    'resumo', case when p_etapa is null then (
      select jsonb_build_object(
               'abertos', count(*) filter (where b.status = 'open'),
               'sem_valor', count(*) filter (where b.status = 'open'
                                               and coalesce(b.value_cents, 0) = 0
                                               and coalesce(b.recurring_value_cents, 0) = 0),
               'parados', count(*) filter (where b.status = 'open'
                                             and b.stage_changed_at < p_parado_antes
                                             and (b.last_activity_at is null
                                                  or b.last_activity_at < p_parado_antes)),
               'abertos_por_etapa', coalesce((
                  select jsonb_object_agg(z.stage_id, z.n)
                    from (select b2.stage_id, count(*) as n from base b2
                           where b2.status = 'open' group by b2.stage_id) z), '{}'::jsonb))
        from base b) end,
    'opcoes', case when p_etapa is null then jsonb_build_object(
      'etiquetas', coalesce((
        select jsonb_agg(distinct z.tag)
          from (
            select unnest(b.tags) as tag from base b
            union
            select unnest(c.tags) from public.contacts c
             where c.organization_id = (select organization_id from funil)
               and c.id in (select b.contact_id from base b where b.contact_id is not null)
            union
            select unnest(cv.tags) from public.conversations cv
             where cv.organization_id = (select organization_id from funil)
               and cv.contact_id in (select b.contact_id from base b where b.contact_id is not null)
          ) z
         where z.tag is not null), '[]'::jsonb),
      'motivos', coalesce((
        select jsonb_agg(distinct b.lost_reason)
          from base b
         where b.status = 'lost' and coalesce(b.lost_reason, '') <> ''), '[]'::jsonb)
    ) end
  );
$$;

revoke all on function public.fn_quadro_do_funil(uuid, jsonb, uuid[], timestamptz, timestamptz, uuid, integer, integer, jsonb, uuid, integer) from public, anon;
grant execute on function public.fn_quadro_do_funil(uuid, jsonb, uuid[], timestamptz, timestamptz, uuid, integer, integer, jsonb, uuid, integer) to authenticated, service_role;

notify pgrst, 'reload schema';

-- ---- fim: leitura de contatos sem a regra de escrita (migration 9977) ----
