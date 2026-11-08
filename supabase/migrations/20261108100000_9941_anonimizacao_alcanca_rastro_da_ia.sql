-- manifest: Anonimizar o contato apaga o texto do erro do turno e o de cada ferramenta no rastro da IA (agent_turn_traces) dele e das conversas dele, por gatilho em contacts como as irmãs (a tabela não tem FK para contacts e a cascata pelo catálogo não a alcança); cura os já anonimizados. Idempotente.

-- ---- anonimização alcança o rastro do turno da IA (migration 9941) ----
-- O rastro guarda o texto do erro do turno e o de cada ferramenta, que pode
-- trazer o que o contato escreveu ou o que um servidor remoto ecoou. A tabela
-- não tem chave estrangeira para `contacts`, então a cascata guiada pelo
-- catálogo não a enxerga. Um gatilho por tabela, como as irmãs: anonimizar o
-- contato apaga esses textos nos rastros dele e das conversas dele. Contagens,
-- custo, estado e nomes das ferramentas ficam: são registro de operação.
create or replace function public.fn_redigir_tracos_do_contato_anonimizado()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $f$
begin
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
    and (t.contact_id = new.id
         or t.conversation_id in (
           select c.id from public.conversations c
            where c.organization_id = new.organization_id and c.contact_id = new.id))
    and (t.error_message is not null
         or jsonb_path_exists(t.ferramentas, '$[*] ? (@.erro != null)'));
  return new;
end
$f$;
revoke all on function public.fn_redigir_tracos_do_contato_anonimizado() from public, anon, authenticated;

drop trigger if exists trg_redigir_tracos_ao_anonimizar on public.contacts;
create trigger trg_redigir_tracos_ao_anonimizar
  after update of is_anonymized on public.contacts
  for each row
  when (new.is_anonymized is true and old.is_anonymized is distinct from true)
  execute function public.fn_redigir_tracos_do_contato_anonimizado();

-- Cura: contatos que já estavam anonimizados antes do gatilho.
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
where (t.error_message is not null
       or jsonb_path_exists(t.ferramentas, '$[*] ? (@.erro != null)'))
  and exists (
    select 1 from public.contacts k
     where k.organization_id = t.organization_id and k.is_anonymized
       and (k.id = t.contact_id
            or k.id = (select c.contact_id from public.conversations c
                        where c.id = t.conversation_id and c.organization_id = t.organization_id)));
-- ---- fim: anonimização alcança o rastro do turno da IA (migration 9941) ----
