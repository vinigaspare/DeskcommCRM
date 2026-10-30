-- manifest: **Nautilus: conversa direta e foto da equipe.** `team_chat_channels` ganha `tipo` (`canal` ou `direta`): a direta é a conversa entre DUAS pessoas da empresa, guardadas em `pessoa_a < pessoa_b` (o par em ordem, então a mesma dupla tem uma conversa só, pelo índice único), sem nome, e reusa mensagens, fio, leitura e menção do canal. Só os dois enxergam: a rota `/api/v1/chat-da-equipe` confere o par além da organização. A foto do perfil sobe para o bucket PRIVADO `team-photos` (`<user_id>/<uuid>.<png|jpg>`, 2 MB, sem policy: só o `service_role` lê e grava) e é servida por `/api/v1/equipe/pessoas/<id>/foto`, que exige ser da mesma empresa. Idempotente.

alter table public.team_chat_channels
  add column if not exists tipo text not null default 'canal',
  add column if not exists pessoa_a uuid references auth.users(id) on delete cascade,
  add column if not exists pessoa_b uuid references auth.users(id) on delete cascade;

-- A conversa direta não tem nome: quem ela é sai do par.
alter table public.team_chat_channels alter column nome drop not null;

alter table public.team_chat_channels
  drop constraint if exists team_chat_channels_nome_formato;
alter table public.team_chat_channels
  add constraint team_chat_channels_nome_formato
    check (nome is null or (nome = lower(nome) and nome !~ '\s' and char_length(nome) between 1 and 40));

alter table public.team_chat_channels
  drop constraint if exists team_chat_channels_tipo;
alter table public.team_chat_channels
  add constraint team_chat_channels_tipo check (
    (tipo = 'canal' and nome is not null and pessoa_a is null and pessoa_b is null)
    or (tipo = 'direta' and nome is null and pessoa_a is not null and pessoa_b is not null and pessoa_a < pessoa_b)
  );

-- Uma conversa direta por dupla, por empresa.
create unique index if not exists team_chat_channels_direta_uk
  on public.team_chat_channels (organization_id, pessoa_a, pessoa_b)
  where tipo = 'direta';
create index if not exists team_chat_channels_direta_b_idx
  on public.team_chat_channels (organization_id, pessoa_b)
  where tipo = 'direta';

comment on column public.team_chat_channels.tipo is
  'canal = conversa da equipe com nome (#geral); direta = conversa entre pessoa_a e pessoa_b (pessoa_a < pessoa_b), que só os dois enxergam.';

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('team-photos', 'team-photos', false, 2097152, array['image/jpeg', 'image/png'])
on conflict (id) do update
  set public             = excluded.public,
      file_size_limit    = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

notify pgrst, 'reload schema';
