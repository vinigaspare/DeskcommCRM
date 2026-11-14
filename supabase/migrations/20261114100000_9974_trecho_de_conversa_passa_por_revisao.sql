-- manifest: trecho que vem de conversa entra no acervo como pendente (ai_chunks.review_status) e a busca da IA (fn_buscar_trechos_das_fontes e retrieve_top_k_chunks) só lê o aprovado; gerente ou administrador aprova ou descarta pela tela (fn_acervo_decidir_trecho), e o descarte guarda o hash do trecho na conversa (conversations.rag_trechos_descartados) para a ingestão não trazê-lo de volta; os trechos de conversa que já estavam no acervo viram pendentes uma vez só, sem apagar nada

-- ---- trecho de conversa passa por revisão antes de entrar no acervo (migration 9974) ----
--
-- Cria função: entra ANTES da VARREDURA anon. Só toca `ai_chunks`,
-- `ai_knowledge_sources` e `conversations`, que nascem no corpo do dump.
--
-- O anonimizador tira documento, e-mail, telefone e os primeiros nomes que
-- conhece; sobrenome e nome fora da lista passam. O trecho de conversa ia
-- direto para o acervo da empresa, que a IA lê ao atender OUTROS clientes.
-- Agora ele nasce `pending` e só vale para a busca depois que alguém da gestão
-- o lê como vai ficar e aprova. Material enviado pela equipe (FAQ, documento,
-- catálogo, central de ajuda) segue nascendo `approved`: é o default da coluna,
-- e o indexador não muda.
--
-- Os trechos de conversa que JÁ estavam no acervo viram `pending` na primeira
-- aplicação, e só nela: o bloco só roda quando a coluna ainda não existe. O
-- `update.sh` reaplica o baseline inteiro a cada atualização, e rodar o
-- backfill de novo desfaria toda aprovação dada desde então. Nada é apagado:
-- a fila mostra o que a IA deixou de ler, e quem revisa decide.
do $$
begin
  if not exists (
    select 1 from information_schema.columns
     where table_schema = 'public' and table_name = 'ai_chunks' and column_name = 'review_status'
  ) then
    alter table public.ai_chunks
      add column review_status text not null default 'approved';

    update public.ai_chunks c
       set review_status = 'pending'
     where c.metadata ? 'conversation_id'
        or c.metadata ->> 'source_type' in ('conversas', 'conversation', 'conversations')
        or exists (
             select 1 from public.ai_knowledge_sources s
              where s.id = c.knowledge_source_id
                and s.organization_id = c.organization_id
                and s.source_type in ('conversas', 'conversation', 'conversations')
           );
  end if;
end $$;

alter table public.ai_chunks
  drop constraint if exists ai_chunks_review_status_check;
alter table public.ai_chunks
  add constraint ai_chunks_review_status_check
  check (review_status in ('pending', 'approved'));

comment on column public.ai_chunks.review_status is
  'pending: trecho vindo de conversa, esperando a gestão ler e aprovar; a busca da IA não o lê. approved: vale para a busca. Material enviado pela equipe nasce approved.';

-- A fila de revisão é lida por organização, do mais antigo para o mais novo.
create index if not exists idx_ai_chunks_pendentes
  on public.ai_chunks (organization_id, created_at)
  where review_status = 'pending';

-- O descarte não pode voltar na rodada seguinte. A conversa já sai da fila do
-- lote como `ingested`; mas quem desmarca e marca de novo a conversa a devolve
-- à fila, e o mesmo texto anonimizado gera o mesmo trecho, com o mesmo hash. A
-- ingestão pula todo hash desta lista.
alter table public.conversations
  add column if not exists rag_trechos_descartados text[] not null default '{}'::text[];

comment on column public.conversations.rag_trechos_descartados is
  'content_hash dos trechos desta conversa que a gestão descartou na revisão do acervo; a ingestão de conversas não os grava de novo.';

-- A busca da IA só lê o aprovado. Mesma assinatura, mesmo corpo, mais um filtro.
create or replace function public.fn_buscar_trechos_das_fontes(
  p_organization_id uuid,
  p_source_ids uuid[],
  p_embedding public.vector,
  p_k integer default 5,
  p_threshold real default 0.40,
  p_embedding_model text default null
) returns table(
  chunk_id uuid,
  knowledge_source_id uuid,
  source_name text,
  content text,
  similarity real,
  metadata jsonb
)
  language plpgsql stable security definer
  set search_path to 'public'
as $$
begin
  if auth.uid() is not null
     and not public.fn_role_at_least(p_organization_id, 'viewer') then
    raise exception 'caller_not_authorized_for_org'
      using hint = 'fn_buscar_trechos_das_fontes: caller must be an active member of the organization';
  end if;

  return query
  select
    c.id as chunk_id,
    c.knowledge_source_id,
    s.name as source_name,
    c.content,
    (1 - (c.embedding <=> p_embedding))::real as similarity,
    c.metadata
  from public.ai_chunks c
  join public.ai_knowledge_sources s
    on s.id = c.knowledge_source_id
   and s.organization_id = c.organization_id
  join public.ai_knowledge_versions v
    on v.id = c.kb_version_id
  where c.organization_id = p_organization_id
    and s.id = any(p_source_ids)
    and s.is_active
    and s.status = 'ready'
    and c.kb_version_id = s.active_kb_version_id
    and c.review_status = 'approved'
    and (
      p_embedding_model is null
      or v.embedding_model is null
      or v.embedding_model = p_embedding_model
    )
    and (1 - (c.embedding <=> p_embedding)) >= p_threshold
  order by c.embedding <=> p_embedding asc
  limit greatest(p_k, 0);
end $$;

revoke execute on function public.fn_buscar_trechos_das_fontes(uuid, uuid[], public.vector, integer, real, text) from public, anon;
grant  execute on function public.fn_buscar_trechos_das_fontes(uuid, uuid[], public.vector, integer, real, text) to authenticated, service_role;

-- O caminho legado (uma versão de índice do agente) também só lê o aprovado:
-- uma versão anterior à 0181 mistura material de várias fontes, conversas
-- inclusive.
create or replace function public.retrieve_top_k_chunks(
  p_organization_id uuid,
  p_kb_version_id uuid,
  p_embedding public.vector,
  p_k integer default 5,
  p_threshold real default 0.40
) returns table (
  chunk_id uuid,
  knowledge_source_id uuid,
  content text,
  similarity real,
  metadata jsonb
)
  language plpgsql stable security definer
  set search_path to 'public'
as $$
begin
  if auth.uid() is not null
     and not public.fn_role_at_least(p_organization_id, 'viewer') then
    raise exception 'caller_not_authorized_for_org'
      using hint = 'retrieve_top_k_chunks: caller must be an active member of the organization';
  end if;

  return query
  select
    c.id as chunk_id,
    c.knowledge_source_id,
    c.content,
    (1 - (c.embedding <=> p_embedding))::real as similarity,
    c.metadata
  from public.ai_chunks c
  where c.organization_id = p_organization_id
    and c.kb_version_id   = p_kb_version_id
    and c.review_status   = 'approved'
    and (1 - (c.embedding <=> p_embedding)) >= p_threshold
  order by c.embedding <=> p_embedding asc
  limit greatest(p_k, 0);
end $$;

revoke execute on function public.retrieve_top_k_chunks(uuid, uuid, public.vector, integer, real) from public, anon;
grant  execute on function public.retrieve_top_k_chunks(uuid, uuid, public.vector, integer, real) to authenticated, service_role;

-- Aprovar ou descartar UM trecho pendente. Quem chama é a rota da tela de
-- revisão, com a chave de serviço, depois de conferir que a sessão é de gerente
-- ou administrador da organização; o org vem da sessão, nunca do corpo.
--
-- Só decide trecho `pending` da própria organização: aprovado não volta a
-- pendente por aqui, e trecho de outra empresa é a mesma resposta que trecho
-- inexistente (null). Descartar apaga o trecho e guarda o hash dele na conversa
-- de origem, na mesma transação, para a ingestão não o regravar.
create or replace function public.fn_acervo_decidir_trecho(
  p_org uuid,
  p_chunk uuid,
  p_decisao text
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_conversa text;
  v_hash text;
  v_fonte uuid;
begin
  if auth.uid() is not null and not public.fn_role_at_least(p_org, 'manager') then
    raise exception 'caller_not_authorized_for_org'
      using hint = 'fn_acervo_decidir_trecho: caller must be manager of the organization';
  end if;
  if p_decisao is null or p_decisao not in ('aprovar', 'descartar') then
    raise exception 'decisao_invalida' using errcode = '22023';
  end if;

  select c.metadata ->> 'conversation_id', c.content_hash, c.knowledge_source_id
    into v_conversa, v_hash, v_fonte
    from public.ai_chunks c
   where c.id = p_chunk
     and c.organization_id = p_org
     and c.review_status = 'pending'
   for update;

  if not found then
    return null;
  end if;

  if p_decisao = 'aprovar' then
    update public.ai_chunks
       set review_status = 'approved'
     where id = p_chunk and organization_id = p_org;
  else
    delete from public.ai_chunks
     where id = p_chunk and organization_id = p_org;

    if v_conversa ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
      update public.conversations
         set rag_trechos_descartados = array_append(rag_trechos_descartados, v_hash)
       where id = v_conversa::uuid
         and organization_id = p_org
         and not (v_hash = any(rag_trechos_descartados));
    end if;
  end if;

  return jsonb_build_object(
    'decisao', p_decisao,
    'conversation_id', v_conversa,
    'knowledge_source_id', v_fonte
  );
end;
$$;

revoke execute on function public.fn_acervo_decidir_trecho(uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.fn_acervo_decidir_trecho(uuid, uuid, text) to service_role;

-- ---- fim: trecho de conversa passa por revisão antes de entrar no acervo (migration 9974) ----
