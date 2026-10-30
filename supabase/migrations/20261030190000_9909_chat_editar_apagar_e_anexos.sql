-- manifest: **Nautilus: editar, apagar e anexar no chat da equipe.** `team_chat_messages` ganha `editada_em` (a tela mostra "editada"), `apagada_em`/`apagada_por` (apagar é marcar: o corpo, as menções e os anexos saem, a linha fica e o fio continua) e `anexos` (lista jsonb de `{caminho, nome, tipo, tamanho}`, até 5). O corpo pode ficar vazio quando a mensagem tem anexo ou foi apagada. Os arquivos vão para o bucket PRIVADO `team-chat-files` (`<org>/<canal>/<uuid>.<ext>`, 10 MB, sem policy: só o `service_role` lê e grava), servidos por `/api/v1/chat-da-equipe/mensagens/<id>/anexos/<n>`, que confere a empresa e o par da conversa direta. Idempotente.

alter table public.team_chat_messages
  add column if not exists editada_em timestamptz,
  add column if not exists apagada_em timestamptz,
  add column if not exists apagada_por uuid references auth.users(id) on delete set null,
  add column if not exists anexos jsonb not null default '[]'::jsonb;

-- O corpo vazio passa a valer quando há anexo ou quando a mensagem foi apagada.
alter table public.team_chat_messages
  drop constraint if exists team_chat_messages_corpo_tamanho;
alter table public.team_chat_messages
  add constraint team_chat_messages_corpo_tamanho check (
    char_length(corpo) <= 4000
    and (
      char_length(btrim(corpo)) >= 1
      or apagada_em is not null
      or (jsonb_typeof(anexos) = 'array' and jsonb_array_length(anexos) > 0)
    )
  );

alter table public.team_chat_messages
  drop constraint if exists team_chat_messages_anexos_teto;
alter table public.team_chat_messages
  add constraint team_chat_messages_anexos_teto check (
    jsonb_typeof(anexos) = 'array' and jsonb_array_length(anexos) <= 5
  );

comment on column public.team_chat_messages.anexos is
  'Arquivos da mensagem: [{caminho, nome, tipo, tamanho}], até 5. caminho = <org>/<canal>/<uuid>.<ext> no bucket privado team-chat-files, gerado pela rota.';
comment on column public.team_chat_messages.apagada_em is
  'Apagar é marcar: corpo vazio, sem menções e sem anexos; a linha fica para o fio continuar.';

insert into storage.buckets (id, name, public, file_size_limit)
values ('team-chat-files', 'team-chat-files', false, 10485760)
on conflict (id) do update
  set public          = excluded.public,
      file_size_limit = excluded.file_size_limit;

notify pgrst, 'reload schema';
