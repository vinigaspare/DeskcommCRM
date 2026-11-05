-- manifest: A sessão não mexe na marca via_agencia nem na anonimização, e gravar contato passa a exigir atendente; desfazer recusa ou bloqueio exige admin. Achados agencia/via-agencia-apagavel, lgpd/anonymized-flag, contacts-consent e supabase/contacts da auditoria de 04/11/2026.

-- A marca é do servidor nos dois sentidos, e linha marcada não se apaga pela
-- sessão. Revogar segue sendo gravar `revoked_at`. Sem isto, quem entrou pela
-- agência zerava a própria marca e sobrevivia à remoção da agência.
create or replace function public.fn_via_agencia_so_pelo_servidor()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if current_user not in ('authenticated', 'anon') then
    return coalesce(new, old);
  end if;
  if tg_op = 'DELETE' then
    if old.via_agencia then
      raise exception 'via_agencia_so_pelo_servidor' using errcode = '42501';
    end if;
    return old;
  end if;
  if tg_op = 'INSERT' then
    if new.via_agencia then
      raise exception 'via_agencia_so_pelo_servidor' using errcode = '42501';
    end if;
    return new;
  end if;
  if new.via_agencia is distinct from old.via_agencia
     or (old.via_agencia and (new.organization_id is distinct from old.organization_id
                              or new.user_id is distinct from old.user_id)) then
    raise exception 'via_agencia_so_pelo_servidor' using errcode = '42501';
  end if;
  return new;
end $$;
revoke execute on function public.fn_via_agencia_so_pelo_servidor() from public, anon, authenticated;
drop trigger if exists trg_via_agencia_so_pelo_servidor on public.user_organizations;
create trigger trg_via_agencia_so_pelo_servidor
  before insert or update or delete on public.user_organizations
  for each row execute function public.fn_via_agencia_so_pelo_servidor();

-- A RPC do portão é `security definer` e roda como dono, então passa. Testar
-- `auth.uid()` não separaria os dois caminhos; `current_user` separa.
create or replace function public.fn_contacts_anonimizacao_so_pelo_servidor()
returns trigger language plpgsql set search_path = '' as $$
begin
  if current_user not in ('authenticated', 'anon') then return new; end if;
  if new.is_anonymized is distinct from old.is_anonymized
     or new.anonymized_at is distinct from old.anonymized_at then
    raise exception 'contacts_anonimizacao_so_pelo_servidor' using errcode = '42501';
  end if;
  return new;
end $$;
revoke execute on function public.fn_contacts_anonimizacao_so_pelo_servidor() from public, anon, authenticated;
drop trigger if exists trg_contacts_anonimizacao_so_pelo_servidor on public.contacts;
create trigger trg_contacts_anonimizacao_so_pelo_servidor
  before update on public.contacts
  for each row execute function public.fn_contacts_anonimizacao_so_pelo_servidor();

-- Desfazer recusa ou bloqueio segue a régua da rota de desbloqueio: admin.
create or replace function public.fn_contato_recusa_protegida()
returns trigger language plpgsql set search_path = '' as $$
begin
  if current_user not in ('authenticated', 'anon') then return new; end if;
  if ((old.is_blocked and not new.is_blocked)
      or (old.consent->'ligacao'->>'declined_at' is not null and new.consent->'ligacao'->>'declined_at' is null)
      or (old.consent->'marketing'->>'declined_at' is not null and new.consent->'marketing'->>'declined_at' is null))
     and not public.fn_role_at_least(new.organization_id, 'admin') then
    raise exception 'contato_recusa_protegida' using errcode = '42501';
  end if;
  return new;
end $$;
revoke execute on function public.fn_contato_recusa_protegida() from public, anon, authenticated;
drop trigger if exists trg_contato_recusa_protegida on public.contacts;
create trigger trg_contato_recusa_protegida
  before update on public.contacts
  for each row execute function public.fn_contato_recusa_protegida();

-- Daqui em diante nada cria função: o resto vai ao fim do baseline, depois da varredura de anon.

drop policy if exists "tenant_isolation_contacts_write" on public.contacts;
create policy "tenant_isolation_contacts_write" on public.contacts for all
  using ((organization_id in (select public.fn_user_org_ids())
          and public.fn_role_at_least(organization_id, 'agent'))
         or public.fn_is_platform_admin_full())
  with check ((organization_id in (select public.fn_user_org_ids())
          and public.fn_role_at_least(organization_id, 'agent'))
         or public.fn_is_platform_admin_full());
