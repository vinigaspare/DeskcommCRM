-- manifest: Resíduos da auditoria de 04/11. Anonimizar um participante de grupo tira também a menção a ele nas mensagens dos outros e o que a IA derivou da conversa do grupo (resumo, rastro, ferramentas, eventos), com cura do que dá para achar. Quem está na empresa pela agência não reativa vínculo revogado nenhum, nem pela Equipe, nem apagando a linha, nem pelo convite. A agência pode pôr conta nova, e o banco audita (`agencia.conta_adicionada`) e avisa os admins da empresa na Central (kind novo `conta_adicionada_pela_agencia`). Idempotente.

-- O kind novo da Central. Na cadeia de migrations a constraint é reconstruída aqui
-- com a lista inteira; no baseline o valor entra no bloco único da 0105.
alter table public.agent_inbox_items
  drop constraint if exists agent_inbox_items_kind_check;

alter table public.agent_inbox_items
  add constraint agent_inbox_items_kind_check check (kind in (
    'appointment_outcome_required',
    'appointment_recovery_review',
    'qr_rescan',
    'routing_unassigned',
    'job_dead',
    'event_dead',
    'budget_exceeded',
    'handoff',
    'promotion_review',
    'judge_unaligned',
    'followup_dead',
    'snooze_expired',
    'next_action_ambiguous',
    'risk_backlog_seeded',
    'reactivation_expired',
    'capabilities_missing',
    'message_send_stuck',
    'midia_nao_lida',
    'channel_template_review',
    'channel_number_alert',
    'promise_unfulfilled',
    'contact_proposal_expired',
    'budget_warning',
    'conhecimento_nao_indexado',
    'voice_call_missed',
    'case_stale',
    'aviso_de_caso_nao_entregue',
    'followup_sem_agente',
    'canal_mudo_sem_numero',
    'proposal_expired_notice',
    'proposal_acceptance_rate_drop',
    'proposal_promised_not_created',
    'proposta_travada',
    'proposta_pronta_para_revisao',
    'org_reativada',
    'jev_pedido_de_humano',
    'jev_parar_de_receber',
    'canal_pausado',
    'cobranca',
    'email_de_login_trocado',
    'task_due',
    'task_overdue',
    'instagram_alerta',
    'conversao_alerta',
    -- (9945) a agência adicionou uma pessoa à equipe da empresa do cliente.
    'conta_adicionada_pela_agencia',
    'other'
  ));

-- O participante de grupo anonimizado: o que sobra dele FORA das mensagens que ele
-- escreveu. `fn_redigir_conversas_ao_anonimizar` já redige essas mensagens (texto,
-- mídia e `metadata.group_sender`). Ficavam três coisas na conversa do grupo, que
-- pertence ao contato do GRUPO e por isso nenhuma cascata "do contato" alcança:
--   - a menção a ele nas mensagens dos outros: `metadata.mentions` guarda nome,
--     telefone e lid dele, e o corpo guarda `@<lid>`;
--   - o que a IA derivou do que ele disse no grupo: o resumo e os compromissos do
--     checkpoint da conversa do grupo, o texto de erro do rastro do turno e os
--     argumentos e resultados das ferramentas do run que respondeu a mensagem dele;
--   - a prévia e o metadata dos eventos da conversa do grupo no `event_log`.
-- Contagens, horários, estados e nomes de ferramenta ficam: são registro de operação.
--
-- Gatilho por tabela, como as irmãs. O nome começa por `trg_anonimizar_` de
-- propósito: gatilhos do mesmo evento disparam em ordem alfabética, e este precisa
-- rodar ANTES de `trg_redigir_conversas_ao_anonimizar`, que esvazia o metadata das
-- mensagens dele e apaga a única chave (telefone ou lid em `group_sender`) com que
-- se acha em que grupos ele falou.
create or replace function public.fn_redigir_trechos_de_grupo_do_anonimizado()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $f$
declare
  v_variantes text[];
  v_lids text[];
  v_msgs uuid[];
  v_convs uuid[];
  v_lid text;
begin
  -- A mesma chave da cascata das mensagens de grupo: o telefone principal, os
  -- extras e os lids. O gatilho roda no UPDATE da ficha, então `old` ainda tem o
  -- telefone que o mesmo comando está apagando.
  select coalesce(array_agg(distinct v), '{}') into v_variantes
    from (
      select unnest(public.fn_telefone_variantes(coalesce(old.phone_number, new.phone_number))) as v
      union all
      select unnest(public.fn_telefone_variantes(t.phone_number))
        from public.contact_phones t
       where t.organization_id = new.organization_id and t.contact_id = new.id
    ) as todas;
  select coalesce(array_agg(distinct l), '{}') into v_lids
    from (
      select coalesce(old.wa_lid, new.wa_lid) as l
      union all
      select t.wa_lid from public.contact_phones t
       where t.organization_id = new.organization_id and t.contact_id = new.id
    ) as todos
   where l is not null and l ~ '^\d{5,40}$';

  if cardinality(v_variantes) = 0 and cardinality(v_lids) = 0 then
    return new;
  end if;

  -- As mensagens dele nos grupos, e as conversas de grupo em que ele falou.
  select coalesce(array_agg(m.id), '{}'), coalesce(array_agg(distinct m.conversation_id), '{}')
    into v_msgs, v_convs
    from public.messages m
    join public.conversations c
      on c.id = m.conversation_id and c.organization_id = m.organization_id and c.is_group
   where m.organization_id = new.organization_id
     and m.metadata ? 'group_sender'
     and (
       regexp_replace(coalesce(m.metadata->'group_sender'->>'phone', ''), '\D', '', 'g') = any(v_variantes)
       or (m.metadata->'group_sender'->>'lid' = any(v_lids))
     );

  -- 1 · A menção a ele nas mensagens dos outros. Sai a entrada dele da lista (nome,
  --     telefone e lid) e o `@<lid>` do corpo vira `@anonimizado`. O resto da
  --     mensagem, que é de outra pessoa, fica.
  update public.messages m set
    metadata = case
      when jsonb_typeof(m.metadata->'mentions') = 'array' then
        jsonb_set(m.metadata, '{mentions}', coalesce((
          select jsonb_agg(x.e order by x.ord)
            from jsonb_array_elements(m.metadata->'mentions') with ordinality as x(e, ord)
           where not (
             coalesce(x.e->>'lid', '') = any(v_lids)
             or (coalesce(x.e->>'phone', '') <> ''
                 and regexp_replace(x.e->>'phone', '\D', '', 'g') = any(v_variantes))
           )
        ), '[]'::jsonb))
      else m.metadata end,
    updated_at = now()
  where m.organization_id = new.organization_id
    and m.conversation_id in (select c.id from public.conversations c
                               where c.organization_id = new.organization_id and c.is_group)
    and jsonb_typeof(m.metadata->'mentions') = 'array'
    and exists (
      select 1 from jsonb_array_elements(m.metadata->'mentions') e
       where coalesce(e->>'lid', '') = any(v_lids)
          or (coalesce(e->>'phone', '') <> ''
              and regexp_replace(e->>'phone', '\D', '', 'g') = any(v_variantes))
    );

  foreach v_lid in array v_lids loop
    update public.messages m set
      body = regexp_replace(m.body, '@' || v_lid || '(?![0-9])', '@anonimizado', 'g'),
      updated_at = now()
    where m.organization_id = new.organization_id
      and m.conversation_id in (select c.id from public.conversations c
                                 where c.organization_id = new.organization_id and c.is_group)
      and m.body like '%@' || v_lid || '%'
      and m.body ~ ('@' || v_lid || '(?![0-9])');
  end loop;

  if cardinality(v_convs) = 0 then
    return new;
  end if;

  -- 2 · O que a IA derivou da conversa do grupo em que ele falou.
  update public.lead_checkpoints set
    rolling_summary = '[resumo anonimizado]',
    commitments = '[]'::jsonb,
    objections = '[]'::jsonb,
    next_action = null,
    declaracao = null
  where organization_id = new.organization_id
    and conversation_id = any(v_convs)
    and (rolling_summary is distinct from '[resumo anonimizado]'
         or commitments <> '[]'::jsonb or objections <> '[]'::jsonb
         or next_action is not null or declaracao is not null);

  update public.agent_turn_traces t set
    error_message = null,
    ferramentas = coalesce((
      select jsonb_agg(
               case when jsonb_typeof(x.f) = 'object' and x.f ? 'erro'
                    then jsonb_set(x.f, '{erro}', 'null'::jsonb)
                    else x.f end
               order by x.ord)
        from jsonb_array_elements(t.ferramentas) with ordinality as x(f, ord)
    ), '[]'::jsonb),
    updated_at = now()
  where t.organization_id = new.organization_id
    and t.conversation_id = any(v_convs)
    and (t.error_message is not null
         or jsonb_path_exists(t.ferramentas, '$[*] ? (@.erro != null)'));

  update public.ai_agent_runs r set
    tool_calls = public.fn_lgpd_redigir_tool_calls(r.tool_calls)
  where r.organization_id = new.organization_id
    and r.inbound_message_id = any(v_msgs)
    and exists (
      select 1 from jsonb_array_elements(r.tool_calls) s
       where coalesce(s->>'redacted', 'false')::boolean is not true
    );

  -- 3 · A prévia e o metadata dos eventos da conversa do grupo.
  update public.event_log e set
    payload = e.payload - array['body_preview', 'metadata'],
    last_error = null
  where e.organization_id = new.organization_id
    and e.entity_kind in ('conversation', 'conversation_note')
    and e.entity_id = any(v_convs)
    and (e.payload ?| array['body_preview', 'metadata'] or e.last_error is not null);

  return new;
end
$f$;
revoke all on function public.fn_redigir_trechos_de_grupo_do_anonimizado() from public, anon, authenticated;

drop trigger if exists trg_anonimizar_trechos_de_grupo on public.contacts;
create trigger trg_anonimizar_trechos_de_grupo
  after update of is_anonymized on public.contacts
  for each row
  when (new.is_anonymized is true and old.is_anonymized is distinct from true)
  execute function public.fn_redigir_trechos_de_grupo_do_anonimizado();

-- Cura, para quem já foi anonimizado: a ficha não tem mais telefone nem lid, então
-- a menção não tem com que casar e fica de fora. O que se acha é a conversa de
-- grupo com mensagem já redigida (`[mensagem anonimizada]` é o rótulo de toda
-- redação), e nela o derivado nascido até a última redação.
with redigidas as (
  select m.organization_id, m.conversation_id, max(m.updated_at) as ate
    from public.messages m
    join public.conversations c
      on c.id = m.conversation_id and c.organization_id = m.organization_id and c.is_group
   where m.body = '[mensagem anonimizada]'
   group by m.organization_id, m.conversation_id
)
update public.lead_checkpoints k set
  rolling_summary = '[resumo anonimizado]',
  commitments = '[]'::jsonb,
  objections = '[]'::jsonb,
  next_action = null,
  declaracao = null
from redigidas r
where k.organization_id = r.organization_id
  and k.conversation_id = r.conversation_id
  and k.created_at <= r.ate
  and (k.rolling_summary is distinct from '[resumo anonimizado]'
       or k.commitments <> '[]'::jsonb or k.objections <> '[]'::jsonb
       or k.next_action is not null or k.declaracao is not null);

with redigidas as (
  select m.organization_id, m.conversation_id, max(m.updated_at) as ate
    from public.messages m
    join public.conversations c
      on c.id = m.conversation_id and c.organization_id = m.organization_id and c.is_group
   where m.body = '[mensagem anonimizada]'
   group by m.organization_id, m.conversation_id
)
update public.agent_turn_traces t set
  error_message = null,
  ferramentas = coalesce((
    select jsonb_agg(
             case when jsonb_typeof(x.f) = 'object' and x.f ? 'erro'
                  then jsonb_set(x.f, '{erro}', 'null'::jsonb)
                  else x.f end
             order by x.ord)
      from jsonb_array_elements(t.ferramentas) with ordinality as x(f, ord)
  ), '[]'::jsonb),
  updated_at = now()
from redigidas r
where t.organization_id = r.organization_id
  and t.conversation_id = r.conversation_id
  and t.created_at <= r.ate
  and (t.error_message is not null
       or jsonb_path_exists(t.ferramentas, '$[*] ? (@.erro != null)'));

update public.ai_agent_runs r set
  tool_calls = public.fn_lgpd_redigir_tool_calls(r.tool_calls)
from public.messages m
join public.conversations c
  on c.id = m.conversation_id and c.organization_id = m.organization_id and c.is_group
where m.body = '[mensagem anonimizada]'
  and r.organization_id = m.organization_id
  and r.inbound_message_id = m.id
  and exists (
    select 1 from jsonb_array_elements(r.tool_calls) s
     where coalesce(s->>'redacted', 'false')::boolean is not true
  );

-- Decisão do dono (08/11/2026): quem foi revogado só volta pelo dono ou por admin da
-- PRÓPRIA empresa. Quem está na empresa pela agência (vínculo `via_agencia`) não
-- reativa vínculo revogado nenhum, da agência ou não, e o convite que ele emite não
-- traz de volta quem foi revogado. Antes o limite valia só para o colega da agência
-- revogado; o membro comum revogado voltava pela tela de Equipe ou pelo convite.
--
-- Esta é a última definição de `fn_agencia_limites_do_vinculo`; o que muda está
-- marcado com (9945).
create or replace function public.fn_agencia_limites_do_vinculo()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if current_user in ('authenticated', 'anon') then
    if tg_op = 'INSERT' then
      if new.encerrado_pela_agencia then
        raise exception 'via_agencia_so_pelo_servidor' using errcode = '42501';
      end if;
    elsif tg_op = 'UPDATE' and new.encerrado_pela_agencia is distinct from old.encerrado_pela_agencia then
      raise exception 'via_agencia_so_pelo_servidor' using errcode = '42501';
    end if;

    if tg_op <> 'INSERT' and exists (
      select 1 from public.user_organizations a
       where a.organization_id = old.organization_id
         and a.user_id = auth.uid()
         and a.via_agencia
         and a.revoked_at is null
    ) then
      if old.role = 'admin' and old.revoked_at is null and not old.via_agencia
         and (tg_op = 'DELETE'
              or new.revoked_at is not null
              or new.role <> 'admin'
              or new.user_id is distinct from old.user_id
              or new.organization_id is distinct from old.organization_id
              or (new.provisional_until_handover and not old.provisional_until_handover)) then
        raise exception 'agencia_nao_age_sobre_o_dono' using errcode = '42501';
      end if;
      -- (9945) Qualquer vínculo revogado, e não só o de alguém da agência.
      if tg_op = 'UPDATE' and old.revoked_at is not null and new.revoked_at is null then
        raise exception 'agencia_nao_reativa_vinculo_revogado' using errcode = '42501';
      end if;
      -- (9945) Apagar a linha revogada apagaria a revogação, e o INSERT seguinte
      -- traria a pessoa de volta como conta nova.
      if tg_op = 'DELETE' and old.revoked_at is not null then
        raise exception 'agencia_nao_reativa_vinculo_revogado' using errcode = '42501';
      end if;
    end if;
  end if;

  if tg_op = 'DELETE' then
    return old;
  end if;
  if new.revoked_at is null then
    new.encerrado_pela_agencia := false;
  end if;
  return new;
end $$;
revoke execute on function public.fn_agencia_limites_do_vinculo() from public, anon, authenticated;
drop trigger if exists trg_agencia_limites_do_vinculo on public.user_organizations;
create trigger trg_agencia_limites_do_vinculo
  before insert or update or delete on public.user_organizations
  for each row execute function public.fn_agencia_limites_do_vinculo();

-- O aceite do convite roda com a chave de serviço e não passa pelo limite acima. O
-- convite emitido por quem está na empresa pela agência não reativa vínculo
-- revogado: a pessoa precisa de um convite do dono. Última definição; o que muda
-- está marcado com (9945).
create or replace function public.fn_accept_team_invite(
  p_user uuid, p_org uuid, p_role text, p_invited_by uuid,
  p_issued_at timestamptz, p_invited_at timestamptz,
  p_interface_settings jsonb
) returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare m public.user_organizations%rowtype;
begin
  if p_role not in ('viewer','agent','manager','admin') then
    raise exception 'invalid_role' using errcode = '22023';
  end if;
  perform pg_advisory_xact_lock(hashtextextended(p_user::text || ':' || p_org::text, 0));
  if not exists(select 1 from public.organizations where id = p_org and status = 'active') then
    raise exception 'organization_unavailable' using errcode = '42501';
  end if;
  select * into m from public.user_organizations
    where organization_id = p_org and user_id = p_user for update;
  if found and m.revoked_at is null and m.accepted_at is not null then
    return jsonb_build_object('id', m.id, 'changed', false);
  end if;
  if found and m.revoked_at is not null and (p_issued_at is null or p_issued_at <= m.revoked_at) then
    raise exception 'invite_revoked' using errcode = '42501';
  end if;
  -- (9945) Convite da agência não traz de volta quem foi revogado.
  if found and m.revoked_at is not null and p_invited_by is not null and exists (
    select 1 from public.user_organizations a
     where a.organization_id = p_org and a.user_id = p_invited_by and a.via_agencia
  ) then
    raise exception 'agencia_nao_reativa_vinculo_revogado' using errcode = '42501';
  end if;
  if m.id is not null then
    update public.user_organizations set role = p_role, revoked_at = null, interface_settings = p_interface_settings,
      invited_by = coalesce(p_invited_by, invited_by), invited_at = p_invited_at,
      accepted_at = now(), updated_at = now()
      where organization_id = p_org and id = m.id returning * into m;
  else
    insert into public.user_organizations(organization_id, user_id, role, invited_by, invited_at, accepted_at, interface_settings)
      values (p_org, p_user, p_role, p_invited_by, p_invited_at, now(), p_interface_settings) returning * into m;
  end if;

  -- O DONO ASSUMIU. Só o vínculo MARCADO como provisório sai, e só ele.
  if p_role = 'admin' then
    delete from public.attendant_availability av
      where av.organization_id = p_org
        and av.user_id <> p_user
        and exists (select 1 from public.user_organizations uo
                     where uo.organization_id = p_org and uo.user_id = av.user_id
                       and uo.provisional_until_handover);

    delete from public.user_organizations uo
      where uo.organization_id = p_org
        and uo.provisional_until_handover
        and uo.user_id <> p_user;
  end if;

  return jsonb_build_object('id', m.id, 'changed', true);
end $$;
revoke all on function public.fn_accept_team_invite(uuid, uuid, text, uuid, timestamptz, timestamptz, jsonb) from public, anon, authenticated;
grant execute on function public.fn_accept_team_invite(uuid, uuid, text, uuid, timestamptz, timestamptz, jsonb) to service_role;

-- Decisão do dono (08/11/2026): a agência PODE pôr conta nova na empresa do
-- cliente, e isso fica registrado. Quando um vínculo passa a valer (nasce aceito,
-- ou o convite é aceito) e quem o pôs ali está na empresa pela agência, o banco
-- grava `agencia.conta_adicionada` na auditoria e abre um aviso na Central para
-- cada admin da empresa que não veio da agência. Quem pôs é a sessão que gravou
-- (a tela de Equipe ou a REST) ou, no aceite pela chave de serviço, quem convidou.
-- O aviso leva o nome e o papel, nunca o e-mail.
create or replace function public.fn_agencia_conta_adicionada_avisa()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_autor uuid;
  v_nome text;
  v_papel text;
  v_avisos int;
begin
  if new.revoked_at is not null or new.accepted_at is null
     or new.via_agencia or new.provisional_until_handover then
    return null;
  end if;
  if tg_op = 'UPDATE' and old.revoked_at is null and old.accepted_at is not null then
    return null;
  end if;

  v_autor := case when auth.uid() is not null and auth.uid() <> new.user_id
                  then auth.uid() else new.invited_by end;
  if v_autor is null or v_autor = new.user_id or not exists (
    select 1 from public.user_organizations a
     where a.organization_id = new.organization_id and a.user_id = v_autor and a.via_agencia
  ) then
    return null;
  end if;

  select nullif(btrim(u.raw_user_meta_data->>'full_name'), '') into v_nome
    from auth.users u where u.id = new.user_id;
  v_papel := case new.role when 'viewer' then 'leitura' when 'agent' then 'atendente'
                           when 'manager' then 'gerente' when 'admin' then 'administrador'
                           else new.role end;

  insert into public.api_audit_log (organization_id, action, actor_user_id, resource_type, resource_id, metadata, bypassed_rls)
  values (new.organization_id, 'agencia.conta_adicionada', v_autor, 'membership', new.id,
          jsonb_build_object('target_user_id', new.user_id, 'role', new.role,
                             'por', case when tg_op = 'INSERT' and new.invited_by is distinct from v_autor
                                         then 'equipe' else 'convite' end),
          true);

  insert into public.agent_inbox_items (organization_id, kind, severity, title, body, para_user_id)
  select new.organization_id, 'conta_adicionada_pela_agencia', 'info',
         'A agência adicionou uma pessoa à equipe',
         format('%s entrou na equipe como %s, adicionada por alguém da agência.',
                coalesce(v_nome, 'Uma pessoa'), v_papel),
         uo.user_id
    from public.user_organizations uo
   where uo.organization_id = new.organization_id
     and uo.role = 'admin' and uo.revoked_at is null
     and not uo.via_agencia and not uo.provisional_until_handover
     and uo.user_id <> new.user_id;
  get diagnostics v_avisos = row_count;

  -- Sem dono na empresa, o aviso fica para a empresa. A exceção é a entrega: o
  -- primeiro admin que não veio da agência É o dono chegando, e avisá-lo de si
  -- mesmo seria ruído na primeira tela dele. A auditoria acima fica.
  if v_avisos = 0 and new.role <> 'admin' then
    insert into public.agent_inbox_items (organization_id, kind, severity, title, body)
    values (new.organization_id, 'conta_adicionada_pela_agencia', 'info',
            'A agência adicionou uma pessoa à equipe',
            format('%s entrou na equipe como %s, adicionada por alguém da agência.',
                   coalesce(v_nome, 'Uma pessoa'), v_papel));
  end if;
  return null;
end $$;
revoke execute on function public.fn_agencia_conta_adicionada_avisa() from public, anon, authenticated;
drop trigger if exists trg_agencia_conta_adicionada_avisa on public.user_organizations;
create trigger trg_agencia_conta_adicionada_avisa
  after insert or update of accepted_at, revoked_at on public.user_organizations
  for each row execute function public.fn_agencia_conta_adicionada_avisa();

notify pgrst, 'reload schema';
