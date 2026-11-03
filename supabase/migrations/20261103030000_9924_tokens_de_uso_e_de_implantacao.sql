-- manifest: Nautilus (6.7 do pós-virada, dois MCPs): `api_tokens` ganha `tipo` (`integracao`, o de sempre; `uso`, o MCP de quem usa, preso a uma pessoa; `implantacao`, o MCP de quem implanta, que só um admin cria) e `user_id` (o dono do token de uso, que precisa existir). O token de uso relê o papel da pessoa a cada chamada e roda com a permissão dela; o de implantação só alcança as ferramentas de montar a empresa; a API REST só aceita o de integração. Toda linha existente vira `integracao`, que é o que ela já era. Idempotente.

alter table public.api_tokens add column if not exists tipo text not null default 'integracao';
alter table public.api_tokens add column if not exists user_id uuid references auth.users(id) on delete cascade;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'api_tokens_tipo_conhecido') then
    alter table public.api_tokens add constraint api_tokens_tipo_conhecido
      check (tipo in ('integracao', 'uso', 'implantacao'));
  end if;
  if not exists (select 1 from pg_constraint where conname = 'api_tokens_uso_tem_dono') then
    alter table public.api_tokens add constraint api_tokens_uso_tem_dono
      check (tipo <> 'uso' or user_id is not null);
  end if;
end $$;

create index if not exists api_tokens_do_usuario
  on public.api_tokens (organization_id, user_id)
  where user_id is not null and revoked_at is null;

comment on column public.api_tokens.tipo is
  'Nautilus 6.7: `integracao` (servidor, permissões marcadas na criação; único aceito pela API REST), `uso` (MCP de quem usa, preso a `user_id`, papel relido a cada chamada) ou `implantacao` (MCP de quem implanta, criado por admin).';
comment on column public.api_tokens.user_id is
  'Dono do token de uso. Sai da empresa ou é apagado, o token deixa de valer (a validação relê o vínculo a cada chamada).';

notify pgrst, 'reload schema';
