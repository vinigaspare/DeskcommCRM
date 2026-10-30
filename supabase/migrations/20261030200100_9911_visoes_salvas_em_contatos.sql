-- manifest: **Nautilus: visões salvas também em Contatos.** `saved_views.tela` passa a aceitar `contatos`, além de `inbox` e `funil`. A visão de Contatos guarda busca, etiquetas, origem, só pessoais, a ordem da tabela, o tamanho da página e as colunas escondidas; quem lê é a própria tela, campo a campo (`filtrosDosContatosSalvos`). Só amplia o vocabulário da CHECK. Sem função nova, então o espelho fica no fim do `baseline.sql`. Idempotente.

alter table public.saved_views
  drop constraint if exists saved_views_tela_conhecida;
alter table public.saved_views
  add constraint saved_views_tela_conhecida check (tela in ('inbox', 'funil', 'contatos'));

comment on table public.saved_views is
  'Visões salvas por pessoa (Nautilus): combinação de filtros com nome, por tela (inbox, funil, contatos). Server-only: RLS sem policies; a rota /api/v1/visoes-salvas filtra organização e pessoa pela sessão.';

notify pgrst, 'reload schema';
