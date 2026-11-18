# Referências do "sem grupo é a lista de hoje" (#3245)

Estes dois arquivos foram GERADOS, não escritos à mão: são o `outerHTML` do
componente ANTES desta mudança (`git show HEAD:` dos arquivos), renderizado com
a mesma fixture de respostas rápidas que o teste usa (`tests/unit/grupos-sem-grupo-e-a-lista-de-hoje.test.tsx`).
O `_r_X_` no lugar dos contadores `_r_<n>_` é a única normalização: eles são
gerados por render (React) e mudam a cada montagem, não a cada mudança de
markup — comparar sem normalizar mediria o contador, não a tela.

- `respostas-rapidas-lista-plana-antes-dos-grupos.html` — o `<ul>` da lista de
  respostas da tela `/app/templates` (arrastar e soltar incluídos).
- `respostas-rapidas-barra-plana-antes-dos-grupos.html` — a barra de recursos
  do Inbox.

A prova: com `grupos` vazio, o componente de hoje tem de produzir EXATAMENTE
este HTML. Quando a lista plana mudar de propósito, a referência é regerada —
o que o teste impede é a mudança SILENCIOSA.

## Regerada em 16/11/2026 (base E)

A lista plana foi regerada quando o botão e o selo mudaram de desenho na Etapa 1
da base E (`components/ui/button.tsx` e `badge.tsx`). Conferido nó a nó contra a
referência anterior: os mesmos 157 nós, e a diferença está só nas classes dessas
duas peças (botão em pílula, selo neutro sem borda). Nenhum nó entrou ou saiu.

## Regerada em 16/11/2026 (base E, Etapa 3: Respostas rápidas em cartões)

A lista plana foi regerada de propósito: na Etapa 3 a resposta rápida deixou de
ser uma linha e virou um CARTÃO (`CartaoDeResposta`, em
`app/app/templates/_components/ListaDeRespostas.tsx`). Desta vez os nós mudaram,
não só as classes:

- saiu o botão do lápis; "Editar resposta rápida" agora é um botão que cobre o
  cartão inteiro (o clique no cartão abre o editor);
- entraram o atalho em pílula (`/oi`), o balão com o começo da mensagem e a
  miniatura da primeira imagem;
- o selo "Compartilhado" passou a dizer "Equipe", e o selo de áudio trocou o
  emoji pelo ícone do microfone.

O que continua igual, e é o que o teste segue cobrando ao lado da fixture: sem
grupo não há seção, cabeçalho nem botão de grupo; a lista é UM `<ul>`, o mesmo
`Droppable` de sempre (`respostas-rapidas`), com um `<li>` por resposta na ordem
do servidor; a alça de arrastar, o editar e a lixeira só aparecem para quem pode
mexer na resposta.

Como foi gerada: um teste temporário renderizou `ListaDeRespostas` com a mesma
fixture de respostas do teste (`TEMPLATES`, `grupos={[]}` e o mesmo `podeMover`),
trocou os contadores `_r_<n>_` por `_r_X_` e gravou o `outerHTML` do `<ul>`.
A barra do Inbox (`respostas-rapidas-barra-plana-antes-dos-grupos.html`) não foi
tocada.

## Barra do Inbox regerada em 18/11/2026 (base E, lote 3 da revisão visual)

`respostas-rapidas-barra-plana-antes-dos-grupos.html` foi regerada de propósito:
no desenho aprovado os atalhos ("Tabela de preços", "Endereço da clínica") são
pílulas cinzas cheias, sem contorno, numa linha só ao lado do "Sugerir resposta".
Conferido nó a nó contra a referência anterior: os mesmos quatro nós (a barra e
os três botões), com os mesmos atributos e textos. Mudaram só as classes: a
barra deixou de quebrar linha e passou a rolar para o lado (`flex-wrap` saiu,
entraram `min-w-0`, `overflow-x-auto` e `gap-1.5`), e o botão trocou o contorno
e o `bg-muted/60` por `bg-surface-elevated`, em 14px (`text-sm`) com o alvo de
toque de 44px (`ds-alvo-44`).

Como foi gerada: um teste temporário renderizou `BarraDeRecursos` com o mesmo
`RECURSOS` e `grupos={[]}` do teste e gravou o `outerHTML` da barra.
