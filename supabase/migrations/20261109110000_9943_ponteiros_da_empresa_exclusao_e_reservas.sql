-- manifest: Toda chave estrangeira de uma coluna entre tabelas da empresa passa a conferir que o destino é da mesma empresa (gatilho gerado do catálogo, que também cobre as tabelas de módulo), com a linha antiga cruzada perdendo o ponteiro anulável e deixando registro; a exclusão da empresa diz qual linha de outra empresa a prende em vez do 23503 cru; a reserva de conta do Instagram sem token é arquivada. Resíduos da auditoria de 04/11/2026. Idempotente.

-- ---- ponteiros entre tabelas da empresa, exclusão e reservas (migration 9943) ----
-- A chave estrangeira simples não passa pela RLS: ela só prova que o id existe, e
-- aceitava o id de outra empresa. A 9936 amarrou parte das referências com gatilho;
-- o resto do catálogo (a etapa e o funil, a tarefa e o contato, o roteador e o
-- agente, e assim por diante) seguia aceitando. Aqui a regra sai do catálogo: toda
-- chave estrangeira de uma coluna, entre duas tabelas que têm `organization_id`,
-- ganha a conferência, inclusive as tabelas que um módulo cria depois.

-- O catálogo dos ponteiros. Fica de fora a chave composta com `organization_id`,
-- que já confere sozinha, a postergável (o gatilho olharia cedo demais) e a de
-- partição, que herda a da tabela mãe.
create or replace function public.fn_ponteiros_entre_empresas()
returns table (
  rel oid,
  tabela text,
  coluna text,
  alvo text,
  coluna_alvo text,
  anulavel boolean,
  acao "char",
  restricao text
)
language sql stable set search_path = '' as $f$
  select c.conrelid, r.relname::text, a.attname::text, t.relname::text, af.attname::text,
         not a.attnotnull, c.confdeltype, c.conname::text
    from pg_catalog.pg_constraint c
    join pg_catalog.pg_class r on r.oid = c.conrelid and r.relkind in ('r', 'p') and not r.relispartition
    join pg_catalog.pg_namespace nr on nr.oid = r.relnamespace and nr.nspname = 'public'
    join pg_catalog.pg_class t on t.oid = c.confrelid
    join pg_catalog.pg_namespace nt on nt.oid = t.relnamespace and nt.nspname = 'public'
    join pg_catalog.pg_attribute a on a.attrelid = c.conrelid and a.attnum = c.conkey[1]
    join pg_catalog.pg_attribute af on af.attrelid = c.confrelid and af.attnum = c.confkey[1]
   where c.contype = 'f'
     and pg_catalog.cardinality(c.conkey) = 1
     and c.conparentid = 0
     and not c.condeferrable
     and a.attname <> 'organization_id'
     and a.atttypid = 'pg_catalog.uuid'::pg_catalog.regtype
     and af.atttypid = 'pg_catalog.uuid'::pg_catalog.regtype
     and exists (select 1 from pg_catalog.pg_attribute o
                  where o.attrelid = c.conrelid and o.attname = 'organization_id' and not o.attisdropped
                    and o.atttypid = 'pg_catalog.uuid'::pg_catalog.regtype)
     and exists (select 1 from pg_catalog.pg_attribute o
                  where o.attrelid = c.confrelid and o.attname = 'organization_id' and not o.attisdropped
                    and o.atttypid = 'pg_catalog.uuid'::pg_catalog.regtype)
$f$;
revoke execute on function public.fn_ponteiros_entre_empresas() from public, anon, authenticated, service_role;

-- A conferência. Os argumentos vêm em trios: coluna, tabela de destino e coluna de
-- destino. Só olha a coluna que mudou, para linha antiga divergente não travar a
-- edição do resto. Linha sem empresa (registro da plataforma) não é conferida, e
-- destino sem empresa (catálogo da plataforma, como a skill global) vale para todas.
-- Destino que não aparece passa: quem responde por ele é a própria chave
-- estrangeira, no fim do comando, e a escrita que cria o destino na mesma instrução
-- (um `with ... insert` encadeado) ainda não é visível aqui.
-- O nome começa por `zzz` para o gatilho rodar depois dos outros da tabela: os que
-- já conferiam a empresa com mensagem própria seguem dando a mesma resposta.
create or replace function public.fn_ponteiros_da_mesma_empresa()
returns trigger language plpgsql security definer set search_path = '' as $f$
declare
  v_novo jsonb;
  v_velho jsonb;
  v_org uuid;
  v_mudou_org boolean := false;
  v_coluna text;
  v_id uuid;
  v_achou boolean;
  v_org_alvo uuid;
  i integer := 0;
begin
  v_novo := to_jsonb(new);
  v_org := (v_novo ->> 'organization_id')::uuid;
  if v_org is null then
    return new;
  end if;
  if tg_op = 'UPDATE' then
    v_velho := to_jsonb(old);
    v_mudou_org := v_org is distinct from (v_velho ->> 'organization_id')::uuid;
  end if;
  while i + 2 < tg_nargs loop
    v_coluna := tg_argv[i];
    if (v_novo ->> v_coluna) is not null
       and not (tg_op = 'UPDATE' and not v_mudou_org
                and (v_novo -> v_coluna) is not distinct from (v_velho -> v_coluna)) then
      v_id := (v_novo ->> v_coluna)::uuid;
      v_achou := null;
      v_org_alvo := null;
      execute format('select true, t.organization_id from public.%I t where t.%I = $1', tg_argv[i + 1], tg_argv[i + 2])
        into v_achou, v_org_alvo using v_id;
      if v_achou and v_org_alvo is not null and v_org_alvo <> v_org then
        raise exception 'referencia_fora_da_empresa'
          using errcode = '23503', detail = format('%s.%s', tg_table_name, v_coluna);
      end if;
    end if;
    i := i + 3;
  end loop;
  return new;
end $f$;
revoke execute on function public.fn_ponteiros_da_mesma_empresa() from public, anon, authenticated;

-- Aplica a conferência a cada tabela do catálogo. Só recria o gatilho quando a lista
-- de ponteiros da tabela mudou, para a reaplicação do baseline não pedir trava de
-- tabela à toa. Antes de cobrir uma coluna pela primeira vez, a linha antiga que
-- aponta para outra empresa perde o ponteiro quando a coluna aceita nulo, e cada
-- empresa afetada ganha uma linha de auditoria com a contagem. Coluna obrigatória
-- fica como está: só quem conhece o caso decide o destino, e a exclusão da empresa
-- dona diz qual linha a prende. Fica de fora a auditoria, que é registro e não se
-- reescreve, e cujo ponteiro vira nulo sozinho.
create or replace function public.fn_amarrar_ponteiros_da_empresa()
returns void language plpgsql set search_path = public as $f$
declare
  v_t record;
  v_p record;
  v_linha record;
  v_args text[];
  v_cols text[];
  v_existente text[];
  v_cobertas text[];
begin
  for v_t in
    select distinct p.rel, p.tabela from public.fn_ponteiros_entre_empresas() p
     where p.tabela <> 'api_audit_log'
     order by p.tabela
  loop
    v_args := '{}';
    v_cols := '{}';
    for v_p in
      select * from public.fn_ponteiros_entre_empresas() p where p.rel = v_t.rel order by p.coluna, p.alvo
    loop
      v_args := v_args || array[v_p.coluna, v_p.alvo, v_p.coluna_alvo];
      if not (v_p.coluna = any (v_cols)) then
        v_cols := v_cols || v_p.coluna;
      end if;
    end loop;

    v_existente := null;
    select array_remove(string_to_array(encode(tg.tgargs, 'escape'), '\000'), '')
      into v_existente
      from pg_trigger tg
     where tg.tgrelid = v_t.rel and tg.tgname = 'zzz_ponteiros_da_mesma_empresa';
    if v_existente is not null and v_existente = v_args then
      continue;
    end if;
    v_cobertas := coalesce(array(select v_existente[k] from generate_subscripts(v_existente, 1) k where k % 3 = 1), '{}');

    for v_p in
      select * from public.fn_ponteiros_entre_empresas() p
       where p.rel = v_t.rel and p.anulavel and not (p.coluna = any (v_cobertas))
    loop
      begin
        for v_linha in execute format(
          'with u as (update public.%1$I r set %2$I = null from public.%3$I t
                       where t.%4$I = r.%2$I and t.organization_id <> r.organization_id
                       returning r.organization_id)
           select organization_id, count(*) as linhas from u group by organization_id',
          v_p.tabela, v_p.coluna, v_p.alvo, v_p.coluna_alvo)
        loop
          insert into public.api_audit_log (organization_id, action, resource_type, bypassed_rls, metadata)
          values (v_linha.organization_id, 'integrity.cross_org_reference_cleared', v_p.tabela, true,
                  jsonb_build_object('tabela', v_p.tabela, 'coluna', v_p.coluna, 'alvo', v_p.alvo,
                                     'linhas', v_linha.linhas));
        end loop;
      exception when others then
        raise warning 'ponteiro de outra empresa não foi anulado em %.%: %', v_p.tabela, v_p.coluna, sqlerrm;
      end;
    end loop;

    execute format('drop trigger if exists zzz_ponteiros_da_mesma_empresa on public.%I', v_t.tabela);
    execute format(
      'create trigger zzz_ponteiros_da_mesma_empresa before insert or update of organization_id, %s on public.%I '
      'for each row execute function public.fn_ponteiros_da_mesma_empresa(%s)',
      (select string_agg(quote_ident(c), ', ' order by o) from unnest(v_cols) with ordinality x(c, o)),
      v_t.tabela,
      (select string_agg(quote_literal(a), ', ' order by o) from unnest(v_args) with ordinality x(a, o)));
  end loop;

  -- A tabela que deixou de ter ponteiro para outra tabela da empresa perde o gatilho.
  for v_t in
    select tg.tgrelid::regclass as rel
      from pg_trigger tg
     where tg.tgname = 'zzz_ponteiros_da_mesma_empresa'
       and tg.tgrelid not in (select p.rel from public.fn_ponteiros_entre_empresas() p where p.tabela <> 'api_audit_log')
  loop
    execute format('drop trigger if exists zzz_ponteiros_da_mesma_empresa on %s', v_t.rel);
  end loop;
end $f$;
revoke execute on function public.fn_amarrar_ponteiros_da_empresa() from public, anon, authenticated, service_role;

-- A tabela que um módulo cria na instalação nasce com a conferência, na mesma
-- transação.
create or replace function public.fn_proteger_modulo_provisionado()
returns void language plpgsql set search_path = public as $f$
begin
  perform public.fn_proteger_tabelas_de_organizacao();
  perform public.fn_financeiro_aplicar_papeis();
  perform public.fn_financeiro_amarrar_empresa();
  perform public.fn_financeiro_valores_do_servidor();
  perform public.fn_aplicar_travas_de_suporte();
  perform public.fn_aplicar_mfa_provada();
  perform public.fn_amarrar_ponteiros_da_empresa();
end $f$;
revoke execute on function public.fn_proteger_modulo_provisionado() from public, anon, authenticated, service_role;

-- Conta do Instagram reservada antes da 9936: a sessão gravava a linha com o id de
-- uma conta que não era dela, sem token, e a dona real recebia "conta em outra
-- empresa". O servidor só cria a linha com o token do login, e toda desconexão
-- arquiva e apaga o token juntos, então linha ativa sem token nunca provou posse.
-- Ela é arquivada, o que libera o id, e a empresa dela ganha a auditoria.
with arquivadas as (
  update public.channel_sessions s
     set archived_at = now(),
         status_reason = 'instagram_reserva_sem_posse'
   where s.provider = 'instagram'
     and s.archived_at is null
     and s.instagram_token_encrypted is null
  returning s.id, s.organization_id
)
insert into public.api_audit_log (organization_id, action, resource_type, resource_id, bypassed_rls, metadata)
select organization_id, 'instagram_channel.reservation_released', 'channel_session', id, true,
       jsonb_build_object('motivo', 'conta ativa sem token: o login do Instagram nunca provou a posse')
  from arquivadas;

-- A exclusão da empresa diz o que a prende. Antes, linha de outra empresa que
-- apontava para um dado desta abortava a transação com o 23503 cru, que a rota
-- traduzia como "a organização não está mais suspensa". Agora a coluna obrigatória
-- sem cascata é conferida antes de tocar em nada, e qualquer outro 23503 da
-- cascata vira a mesma recusa legível, com a tabela e a restrição.
create or replace function public.fn_excluir_organizacao(
  p_org uuid,
  p_actor uuid,
  p_confirmacao text,
  p_motivo text,
  p_request_id text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $f$
declare
  v_org record;
  v_membros uuid[];
  v_removiveis uuid[];
  v_contagens jsonb;
  v_lgpd jsonb;
  v_suporte jsonb;
  v_auditoria jsonb;
  v_inventario jsonb;
  v_tabela regclass;
  v_sobra bigint;
  v_ponteiro record;
  v_presas text[] := '{}';
  v_tabela_presa text;
  v_restricao text;
begin
  if auth.uid() is not null then
    raise exception 'organizacao_exclusao_so_pelo_servidor' using errcode = '42501';
  end if;
  if p_motivo is null or length(btrim(p_motivo)) < 10 then
    raise exception 'organizacao_exclusao_sem_motivo' using errcode = '22023';
  end if;

  select id, slug, display_name, legal_name, cnpj, status, suspended_kind, suspended_at, created_at
    into v_org
    from public.organizations
   where id = p_org
   for update;
  if not found then
    raise exception 'organizacao_inexistente' using errcode = 'PT404';
  end if;
  if v_org.status <> 'suspended' then
    raise exception 'organizacao_nao_suspensa' using errcode = 'PT409';
  end if;
  if coalesce(v_org.suspended_kind, 'administrativa') = 'cobranca'
     or exists (select 1 from public.event_log e
                 where e.organization_id = p_org
                   and e.event_type = 'tenant.suspended'
                   and e.payload->>'kind' = 'cobranca'
                   and e.created_at >= v_org.suspended_at) then
    raise exception 'organizacao_com_cobranca_pendente' using errcode = 'PT409';
  end if;
  if p_confirmacao is distinct from v_org.slug then
    raise exception 'organizacao_confirmacao_divergente' using errcode = '22023';
  end if;

  -- Linha de OUTRA organização que aponta para um dado desta por coluna obrigatória
  -- e sem cascata. A conferência de ponteiros impede que ela nasça hoje; a que já
  -- existia fica, porque o destino dela é de quem conhece o caso. A recusa diz onde
  -- ela está, e nada é apagado.
  for v_ponteiro in
    select p.* from public.fn_ponteiros_entre_empresas() p
     where not p.anulavel and p.acao in ('a', 'r')
  loop
    execute format(
      'select count(*) from public.%I r join public.%I t on t.%I = r.%I
        where t.organization_id = $1 and r.organization_id is distinct from $1',
      v_ponteiro.tabela, v_ponteiro.alvo, v_ponteiro.coluna_alvo, v_ponteiro.coluna)
      into v_sobra using p_org;
    if v_sobra > 0 then
      v_presas := v_presas || format('%s.%s (%s)', v_ponteiro.tabela, v_ponteiro.coluna, v_sobra);
    end if;
  end loop;
  if cardinality(v_presas) > 0 then
    raise exception 'organizacao_presa_por_outra_empresa'
      using errcode = 'PT409',
            detail = array_to_string(v_presas, ', '),
            hint = 'Linhas de outra organização apontam para dados desta. Corrija ou remova essas linhas e tente de novo.';
  end if;

  select coalesce(array_agg(user_id), '{}') into v_membros
    from public.user_organizations where organization_id = p_org;

  select jsonb_build_object(
    'membros', coalesce(array_length(v_membros, 1), 0),
    'contatos', (select count(*) from public.contacts where organization_id = p_org),
    'conversas', (select count(*) from public.conversations where organization_id = p_org),
    'mensagens', (select count(*) from public.messages where organization_id = p_org),
    'leads', (select count(*) from public.crm_leads where organization_id = p_org),
    'canais', (select count(*) from public.channel_sessions where organization_id = p_org)
  ) into v_contagens;

  -- O que a LGPD exige guardar e o cascade apagaria: o atendimento a titular
  -- (tipo, situação, prazos). Sem conteúdo nem contato — só a prova de que o
  -- pedido existiu e como terminou.
  select coalesce(jsonb_agg(jsonb_build_object(
           'id', id, 'tipo', request_type, 'escopo', scope, 'origem', source,
           'situacao', status, 'recebido_em', received_at, 'prazo', due_at,
           'concluido_em', completed_at) order by received_at), '[]'::jsonb)
    into v_lgpd
    from public.lgpd_requests where organization_id = p_org;

  -- Quem da plataforma entrou nesta organização: o registro some com o cascade.
  select coalesce(jsonb_agg(jsonb_build_object(
           'ator', actor_user_id, 'modo', access_mode,
           'inicio', created_at, 'fim', ended_at) order by created_at), '[]'::jsonb)
    into v_suporte
    from public.platform_support_sessions where organization_id = p_org;

  -- O que o app vai desligar lá fora, sem credencial: é a memória da retomada.
  select jsonb_build_object(
           'canais', coalesce((
             select jsonb_agg(jsonb_build_object(
                      'id', id, 'provider', provider,
                      'waha_session_name', waha_session_name,
                      'meta_phone_number_id', meta_phone_number_id,
                      'wacalls_session_id', wacalls_session_id,
                      'archived_at', archived_at) order by id)
               from public.channel_sessions where organization_id = p_org), '[]'::jsonb),
           'nuvemshop_store_id', (
             select store_metadata->>'store_id' from public.tenant_integrations
              where organization_id = p_org and provider = 'nuvemshop' limit 1))
    into v_inventario;

  -- A trilha que vai perder a org no SET NULL: quantas linhas e de quando.
  select jsonb_build_object('linhas', count(*), 'primeira_em', min(created_at),
                            'ultima_em', max(created_at))
    into v_auditoria
    from public.api_audit_log where organization_id = p_org;

  -- A lápide: `organization_id` nulo de propósito (a linha sobrevive à
  -- exclusão sem depender do SET NULL), `resource_id` = a organização.
  insert into public.api_audit_log
    (organization_id, actor_user_id, acting_as_platform_admin, action,
     resource_type, resource_id, request_id, bypassed_rls, metadata)
  values
    (null, p_actor, true, 'organization.deleted', 'organization', p_org,
     p_request_id, true,
     jsonb_build_object(
       'slug', v_org.slug, 'display_name', v_org.display_name,
       'legal_name', v_org.legal_name, 'cnpj', v_org.cnpj,
       'criada_em', v_org.created_at, 'motivo', btrim(p_motivo),
       'suspended_kind', coalesce(v_org.suspended_kind, 'administrativa'),
       'contagens', v_contagens, 'lgpd_requests', v_lgpd,
       'acompanhamentos_de_suporte', v_suporte,
       'membros', to_jsonb(v_membros), 'auditoria', v_auditoria,
       'inventario_externo', v_inventario));

  -- R1: tira o caminho agente → lead → event_log da cascata.
  delete from public.crm_leads where organization_id = p_org;

  -- Sem FK para organizations: sairia órfã com o corpo cru dos webhooks.
  delete from public.webhook_events_log
   where organization_id = p_org
      or channel_session_id in (select id from public.channel_sessions where organization_id = p_org);

  begin
    delete from public.organizations where id = p_org;
  exception when foreign_key_violation then
    get stacked diagnostics v_tabela_presa = table_name, v_restricao = constraint_name;
    raise exception 'organizacao_presa_por_referencia'
      using errcode = 'PT409',
            detail = format('%s (%s)', v_tabela_presa, v_restricao),
            hint = 'Uma linha fora do alcance da exclusão aponta para dados desta organização. Corrija essa referência e tente de novo.';
  end;

  -- Conferência: nenhuma tabela pode guardar linha desta organização — vale
  -- também para as tabelas que módulos criam em runtime (ADR-0002).
  for v_tabela in
    select a.attrelid::regclass
      from pg_attribute a
      join pg_class c on c.oid = a.attrelid and c.relkind = 'r'
      join pg_namespace n on n.oid = c.relnamespace and n.nspname = 'public'
     where a.attname = 'organization_id' and not a.attisdropped
  loop
    execute format('select count(*) from %s where organization_id = $1', v_tabela)
      into v_sobra using p_org;
    if v_sobra > 0 then
      raise exception 'organizacao_exclusao_incompleta: % linha(s) em %', v_sobra, v_tabela
        using errcode = 'P0001';
    end if;
  end loop;

  -- Logins que pertenciam SÓ a esta organização (régua em fn_logins_sem_vinculo).
  v_removiveis := public.fn_logins_sem_vinculo(v_membros);

  return jsonb_build_object(
    'organizacao', p_org,
    'slug', v_org.slug,
    'contagens', v_contagens,
    'membros', to_jsonb(v_membros),
    'usuarios_removiveis', to_jsonb(v_removiveis));
end;
$f$;

revoke execute on function public.fn_excluir_organizacao(uuid, uuid, text, text, text) from public, anon, authenticated;
grant execute on function public.fn_excluir_organizacao(uuid, uuid, text, text, text) to service_role;

-- Lista de exclusão das campanhas: o hash novo é HMAC com chave derivada da chave
-- da instalação, e leva a organização junto. O antigo, SHA-256 puro, segue valendo
-- até o worker regravá-lo a partir do telefone do contato (lib/campanhas/exclusoes.ts).
comment on column public.campaign_suppressions.recipient_address_hash is
  'Hash do telefone normalizado (E.164). Formato atual: h1:<hex> = HMAC-SHA256 com chave derivada de AI_CRED_AES_KEY sobre organization_id|telefone. Formato antigo: SHA-256 puro em hex, ainda lido, regravado pelo worker quando o telefone do contato confere. O cálculo mora em lib/campanhas/exclusoes.ts.';

notify pgrst, 'reload schema';
-- ---- fim: ponteiros entre tabelas da empresa, exclusão e reservas (migration 9943) ----

-- ---- ponteiros da empresa: a conferência alcança todas as tabelas (migration 9943) ----
-- No fim do arquivo porque várias tabelas tenant-aware nascem depois do bloco que
-- define a função (e da VARREDURA anon). Em quem atualiza, só recria o gatilho da
-- tabela cuja lista de ponteiros mudou.
do $$ begin
  perform public.fn_amarrar_ponteiros_da_empresa();
end $$;
-- ---- fim: ponteiros da empresa, a conferência alcança todas as tabelas (migration 9943) ----
