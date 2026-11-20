# Visual review, lote 5: Clientes group, desktop (19/11/2026)

## Scope and what was measured

- Source: `auditoria-3/desk-claro/*.png` (1440x900, scale 1). Every file in the group exists.
- **Not reviewable (module off, "404 Página não encontrada"):** empresas, pessoas, importacoes, propostas, comandas.
- `auditoria-3/relatorio.json` does not exist, so no overflow, axe or CLS data was used. Pixel measurements were taken from the PNGs.
- Funnel board: the 1.224-scale board screenshot (scratchpad, not versioned) (1366 at 1.224) was captured at 11:52:15, and `components/kanban/KanbanCard.tsx` was saved again at 11:52:52. Because of that, the card measurements come from the board screenshot of the audit run (scratchpad, not versioned), captured at 12:05 at scale 1 after the last edit, and were checked against the 1.22 capture. The origin pill in the 1.22 capture is the older, larger one (22px) and is now 20px/11px in code.
- Files are relative to the worktree root. Nothing was edited.

---

## Funnel board and card (`components/kanban/KanbanCard.tsx`, `StageColumn.tsx`)

1. **Footer wraps "2d" onto a line of its own.**
   - Where: Rafael Costa, Gustavo Reis and the second cards of other columns.
   - Problem: when owner name, origin and task icons fill the 212px content width, the 2-character stage age drops to a new right-aligned line. That adds about 22px of height per card, holding only "2d". With the long names in the demo, it happens on about half the cards.
   - Source: `KanbanCard.tsx:463-481` (footer is `flex-wrap`; age is `ml-auto`). The owner label comes from `components/kanban/OwnerBadge.tsx:85-90` (`max-w-[9rem]`).
   - Fix: inside the card, show only the owner's disc and put the name in its `title` (a `soDisco` prop on `OwnerBadge`). That frees about 35px, so the age always fits on the line. Change the footer `flex-wrap` → `flex-nowrap`.

2. **Card padding is 14px.**
   - Problem: card edge at x=268, first tag at x=282. That is under the 16px floor, and the footer and phone rows sit close to the edge.
   - Source: `KanbanCard.tsx:182` `p-3.5`.
   - Fix: `p-3.5` → `p-4`. Do it together with item 1, because it removes 4px of width.

3. **The paused-deal row is cut and repeats itself.**
   - Problem: it reads "Retomar cont… · Retomar · Encerrar". The label is truncated, the "· vence em Xh" part is never visible, and the label says the same thing as the button next to it.
   - Source: `components/kanban/ReactivationSlot.tsx:61-69`.
   - Fix: change the label `t("Retomar contato?")` → `t("Sem resposta")`, move the expiry into the span's `title`, and keep the two buttons.

4. **A single tag is cut where there is room.**
   - Problem: Beatriz Xavier's card shows "Tratamento …" with about 110px free to its right. The 45% cap applies even when there is only one tag. The same happens with "Clareamen…" in Fechado.
   - Source: `KanbanCard.tsx:218` `max-w-[45%]`.
   - Fix: `card.tags.length === 1 ? "max-w-full" : "max-w-[45%]"`.

5. **The channel badge covers the second initial.**
   - Problem: the badge is 18px plus a 2px ring, offset -2px on a 40px avatar. It overlaps the lower right of the second letter. At 1.22, "PL" reads as "PI" and "GR" reads as "GP"; at scale 1 it touches the letter.
   - Source: `components/nautilus/AvatarDoContato.tsx:62`.
   - Fix: `size-[18px]` → `size-4`, and `-bottom-0.5 -right-0.5` → `-bottom-1 -right-1`.

6. **Three blue fills per card compete with the name and the value.**
   - Problem: each card carries a solid blue owner disc, a solid blue unread count and a blue origin pill. With 20 cards on screen, that is about 50 blue spots, and the eye goes to them before "Juliana Prado / R$ 1.250".
   - Source: `OwnerBadge.tsx:80` (`bg-accent`) and `components/kanban/ConversaSlot.tsx:86` (`bg-primary`).
   - Fix: owner disc `bg-accent text-accent-foreground` → `bg-neutral-700 text-white`. It stays a solid disc against the agent's hollow ring, so the geometry rule is kept. The unread count stays blue, because it is the only one that asks for action.

7. **Three left edges in each column header.**
   - Problem: card edge at x=268, total "R$ 38.400" at x=272, stage name at x=276.
   - Source: the editable name has `px-1` (`StageColumn.tsx:413`); the header uses `sm:px-3` (`:221`, `:282`) while the drop area uses `sm:p-2` (`:307`).
   - Fix: `px-1` → `-mx-1 px-1` in the input, and header `sm:px-3` → `sm:px-2` in both rows (221 and 282). Name, total and card then share x=268.

8. **The count pill does not reach the column's right edge.**
   - Problem: the "64" pill ends 26px left of the card's right edge, because the invisible "select stage" checkbox (16px plus an 8px gap) holds space after it.
   - Source: `StageColumn.tsx:242-276`.
   - Fix: make the checkbox `absolute right-2 top-3` (opacity logic unchanged) and give the header row `relative`.

9. **The message and phone rows do not line up.**
   - Problem: the message row is indented 4px further than the phone row and set in 11px against the phone's 12px.
   - Source: `ConversaSlot.tsx:72` `px-1 ... text-[11px]`.
   - Fix: `px-1` → `-mx-1 px-1` and `text-[11px]` → `text-xs`.

10. **The same tags and origin are drawn smaller here than in Contatos.**
    - Problem: the card uses 11px for tags, origin, age and tasks, and 10px for the unread count and owner initials. Contatos draws the same tag and origin pills at 12px.
    - Source: `KanbanCard.tsx:218,224,473,477` and `components/kanban/TarefasNoCard.tsx:36`.
    - Fix: `text-[11px]` → `text-xs` once items 1 and 4 free the width.

11. **Numbers with no unit.**
    - Problem: "2d" is the time in the stage and "≔1 ⚠1" means one open task, one overdue. Neither says what it counts.
    - Source: `lib/kanban/card-state.ts:293-294` (`${n}d`, `${n}h`) and `TarefasNoCard.tsx:41-46`.
    - Fix: `${n}d` → `${n} dias` (`1 dia`), and `${n}h` → `${n} h`. When a task is overdue, show "1 atrasada" in text instead of the bare ⚠ glyph.

12. **Toolbar controls have three heights.**
    - Problem: in that board screenshot, the segmented rail is 42px (y 144–186), search, "Dona" and "Filtros" are 36px, and "Visões" is 32px (y 149–181) with 13px text and a 12px icon.
    - Source: `components/visoes/VisoesSalvas.tsx:66-68` uses `size="sm"` without the shared `CHIP`. The rail is covered in X1.
    - Fix: give the trigger `className="h-11 shrink-0 gap-1.5 border-transparent px-3.5 text-sm shadow-xs lg:h-9"` (the `CHIP` in `components/kanban/FilterBar.tsx:70`), and remove `size={12}` from the icon.

13. **Cards are 10px apart.**
    - Problem: with dense cards and no border, the 10px gap reads as one long strip.
    - Source: `StageColumn.tsx:308` `gap-2.5`.
    - Fix: `gap-2.5` → `gap-3`.

---

## Problems shared by several screens

**X1. The segmented rail is 42px next to 36px controls.**
- Where: funnel board (Quadro/Lista/Calendário), Tarefas (Lista/Calendário) and the Clientes tabs in the header.
- Problem: a 32px option, 4px padding and a 1px border add up to 42px.
- Source: `components/ui/segmentado-classes.ts`, `trilhoSegmentado` (`p-1`) and `opcaoSegmentada` (`lg:min-h-8`).
- Fix: `p-1` → `p-1 lg:p-0.5`, and `lg:min-h-8` → `lg:min-h-[30px]`. The rail then measures 36px.

**X2. The "Mais › tela" breadcrumb is absolutely positioned and 15px.**
- Problem: it reserves no space, so whatever the page draws first runs into it:
  - Prospecção: about 4px above the step pills (text ends y≈139, pills start y=144).
  - Planos and Campanhas de ligação: it stacks with a second back link 22px below.
- Source: `components/nautilus/CabecalhoDaTela.tsx:280` (`absolute left-4 top-full ... text-[15px]`).
- Fix:
  - Render it in the flow with `md:mt-2` and `text-[15px]` → `text-[13px]`.
  - Remove the duplicate back links: "‹ Tarefas" in `app/app/tasks/planos/_client.tsx:193-200` and "‹ Ver as chamadas" in `app/app/calls/campanhas/_client.tsx:313-321`.

**X3. Empty states are drawn three ways.**
- Planos: a full-width card with a blue primary CTA.
- Campanhas de ligação: a 352px card stranded in the left column, with no CTA.
- Chamadas and Prospecção: a grey secondary CTA.
- Fix: the details are under each screen. The rule is a full-width card with a secondary CTA, because the primary already sits in the header.

**X4. Back links are drawn three ways.**
- Funis: "← Voltar ao quadro", on the right of the title row, ending 14px inside the edge.
- Planos: "‹ Tarefas", above the title, on the left.
- Campanhas: "‹ Ver as chamadas", above the title, on the left.
- Source: `app/app/kanban/page.tsx:110-118`, `app/app/tasks/planos/_client.tsx:193-200`, `app/app/calls/campanhas/_client.tsx:313-321`.
- Fix: after X2 the breadcrumb is the only way back. Keep "Voltar ao quadro", the only one that leads somewhere the breadcrumb does not.

**X5. 15px body text is still on screen.**
- Visible in the screenshots:
  - Planos subtitle (`tasks/planos/_client.tsx:205`)
  - Campanhas subtitle (`calls/campanhas/_client.tsx:325`)
  - Produtos banner (`app/app/products/_client.tsx:497`)
  - Mais descriptions (`components/shell/MaisDaArea.tsx:110`)
  - Tarefas group pill (`app/app/tasks/_components/ListaDeTarefas.tsx:371`)
  - Breadcrumb (X2)
- In code only, not visible in these captures: the open call panel in `app/app/calls/_client.tsx:218,273,316,340,357,368,579,651`.
- Fix: `text-[15px]` → `text-sm` on desktop (`lg:text-sm` wherever mobile needs to stay at 15–16).

---

## Contatos (desk)

1. **Filter row heights do not match.**
   - Problem: the search field is 36px (y 146–182) and the chips (Tag, Origens, Pessoais, Visões, Escolher colunas) are 32px (y 148–180) with 13px text. The funnel draws the same chips at 36px/14px.
   - Source: `app/app/contacts/_client.tsx:278` (`chip` const) together with `size="sm"` at `:366,440,461,514`.
   - Fix: `chip` → `"h-11 shrink-0 gap-1.5 border-transparent bg-surface px-3.5 text-sm shadow-xs lg:h-9"`.
2. **"Visões" uses the funnel icon.** The icon reads as "filter", and the funnel-board chip shares the same source (`VisoesSalvas.tsx:67`). Fix: `Funnel` → `BookmarkSimple`.
3. **"Pessoais" does not say it is a filter.**
   - Problem: it is a toggle chip that lists contacts marked as personal (`_client.tsx:114`), and the label alone does not say that.
   - Fix: `t("Pessoais")` → `t("Só pessoais")`.
4. The table itself has no defect: 53px rows, 32px avatar, 14px bold names, aligned columns.

## Funis (desk)

1. **Raw slug on screen.**
   - Problem: "/pacientes" sits next to "Renomear".
   - Source: `app/app/kanban/_client.tsx:607`.
   - Fix: remove it, or move it into the name's `title`.
2. **Disabled reorder arrows with nothing to reorder.**
   - Problem: with one funnel, both ▲ and ▼ are shown disabled with no explanation.
   - Source: `kanban/_client.tsx:521-544`.
   - Fix: render the group only when `funis.length > 1`.
3. **The "Padrão" badge is 10px.**
   - Source: `kanban/_client.tsx:590` `className="text-[10px]"`.
   - Fix: remove the override; the Badge default is 12px.
4. **The footer note names a menu that does not exist.**
   - Problem: it says "Configurações › Tipos de agendamento", but the menu item is "Ajustes".
   - Source: `kanban/_client.tsx:751-752`.
   - Fix: "Ajustes › Tipos de agendamento".
5. **The funnel name is 16px semibold.**
   - Source: `kanban/_client.tsx:588` `text-base`.
   - Fix: `text-base` → `text-[15px]`, the same as the stage name on the board.

## Tarefas (desk)

1. **Task titles are 16px/700.** That is body text at 16px.
   - Source: `app/app/tasks/_components/ListaDeTarefas.tsx:178` (`tela ? "text-base font-bold ..."`).
   - Fix: `text-base font-bold` → `text-sm font-semibold`, matching the 14px bold names in Contatos.
2. **Eight red fills in one card.**
   - Problem: the "Atrasadas 7" header pill is red, and every row repeats "atrasada N dias" in another red pill. The row text starts in lower case while the group label is capitalised.
   - Source: `ListaDeTarefas.tsx:124-125,136-139`.
   - Fix: inside the Atrasadas group, render the deadline as `text-error-fg` text with no fill, reading "há 5 dias". Keep the pill for the other groups.
3. **The "Todos" filter does not say what it filters.**
   - Problem: it is the responsible person filter, and its options mix genders ("Todos" / "Minhas").
   - Source: `app/app/tasks/_components/TarefasClient.tsx:147-148`.
   - Fix: show "Responsável: todos", the same pattern as "Dona: todas" on the funnel, and use the options "Todas" / "Minhas".
4. **Segmented rail at 42px** (see X1).
5. **"Planos de tarefa" stops short of the right edge.**
   - Problem: the link ends 8px inside the right edge, while "Criar tarefa" above it ends on the edge.
   - Source: `TarefasClient.tsx:188-190` (`px-2`).
   - Fix: `px-2` → `-mr-2 px-2`.

## Planos de tarefa (desk)

1. **Two blue primaries on an empty screen.**
   - Problem: "+ Novo plano" in the header and "Criar o primeiro plano" in the empty card.
   - Source: `app/app/tasks/planos/_client.tsx:263`.
   - Fix: `primary={...}` → `secondary={...}`, as Chamadas already does.
2. **A crowded header block with two different parents.**
   - Problem: breadcrumb "Mais › Planos de tarefa", then "‹ Tarefas" 22px below, then the title "Planos de tarefa" again. The two links point to different parents (Mais and Tarefas).
   - Fix: see X2 and X4.
3. **The subtitle is hard to read.**
   - Problem: "a ação Aplicar um plano de tarefas aplica o plano ao negócio" names an action with no quotes and repeats "aplica… aplicar". It is also 15px.
   - Source: `planos/_client.tsx:205-208`.
   - Fix: "Monte a sequência uma vez e aplique ao negócio pela ação “Aplicar plano de tarefas” das automações.", set in `text-sm`.

## Chamadas (desk)

1. **The "Ligações por dia" card is half empty.**
   - Problem: the 160px chart sits at the top, with about 125px of empty card below it (y 500–625). The row height is set by the campaigns card next to it.
   - Source: `app/app/calls/_client.tsx:538-543`.
   - Fix: Card `p-5` → `flex flex-col p-5`, and `ol` `h-40` → `min-h-40 flex-1`.
2. **Wrong icon.** The phone-campaign empty state uses `Megaphone`, which is the Divulgar icon. Source: `calls/_client.tsx:587`. Fix: `Phone` or `PhoneOutgoing`.
3. The KPI cards have no defect.

## Campanhas de ligação (desk)

1. **The empty state looks broken.**
   - Problem: a 352px card sits in the left column of the master-detail grid, the rest of the page is empty, and the card offers no button.
   - Source: `app/app/calls/campanhas/_client.tsx:332`, `:349-359`.
   - Fix: when `campanhas.length === 0 && !nova`, render the EmptyState outside the grid at full width, with `secondary={{ label: t("Criar campanha"), onClick: () => setNova(true) }}`.
2. **Same Megaphone icon** as on Chamadas (`campanhas/_client.tsx:356`). Fix: `Phone`.
3. **The breadcrumb and back link stack** (X2), and the subtitle is 15px (X5).

## Prospecção (desk)

1. **The step pills are 44px tall with 15px text.** The design allows 36px controls on desktop.
   - Source: `components/nautilus/IndicadorDePassos.tsx:130,134` (`min-h-11`, `text-[15px]`, with no `lg:` variant).
   - Fix: add `lg:min-h-9 lg:text-sm`.
2. **Three blue fills fight for "most important".** They are the solid blue current step, the "+ Nova busca" primary, and the full-width "Buscar empresas".
   - Source: the current-step style in `IndicadorDePassos.tsx`.
   - Fix: the current step becomes `bg-accent-50 text-accent-700`, like the active segmented option.
3. **The second option is cut off.**
   - Problem: the segmented control reads "Buscar no Google Maps | Usar minha planilh", clipped at the card edge.
   - Source: `app/app/prospecting/_client.tsx:933-940`.
   - Fix: shorten the labels to "Google Maps" / "Minha planilha", or add `lg:px-2.5` to the options.
4. **"Buscar empresas" is disabled with no reason given.**
   - Problem: the button is disabled by `!data?.configured` (`:1080`). The "Falta a chave da Apify" badge only renders when `data` exists, and here `data` failed to load.
   - Fix: when disabled, show a 13px line under the button: "Conecte a chave da Apify em Configurar busca", linked.
5. **The error banner is generic and has no way out.**
   - Problem: it says "Não foi possível concluir a operação. Verifique a configuração…" and offers no action.
   - Source: `prospecting/_client.tsx:740-749`.
   - Fix: add a "Configurar busca" button to the banner.
6. **"Nova busca" appears three times.**
   - Problem: the empty state on the right repeats the header primary and the form on the left.
   - Source: `prospecting/_client.tsx:1266-1268`.
   - Fix: remove `secondary`.
7. **The breadcrumb sits 4px above the step pills** (X2).
8. **40px selects in later steps (code only).** `selectClass` is `lg:h-10` (`prospecting/_client.tsx:104`), which is 40px. Fix: `lg:h-9`.

## Produtos (desk)

1. **Name and price are 20px in a list row.**
   - Source: `app/app/products/_client.tsx:611` (`md:text-xl` bold) and `:640` (`md:text-xl` light).
   - Fix: name → `md:text-[15px] md:font-semibold`, price → `text-[15px] font-medium`.
2. **The icon tile is 44px.** That is above 40px for a list row.
   - Source: `products/_client.tsx:589,597` `size-11`.
   - Fix: `size-11` → `size-10`.
3. **Blue everywhere.**
   - Problem: a full-width blue-tinted banner, seven blue icon tiles, six blue switches and the blue primary. The banner competes with the list.
   - Source: `products/_client.tsx:497`.
   - Fix: banner `bg-accent-soft text-accent-700 text-[15px]` → `bg-surface text-muted-foreground text-sm`; tiles `bg-accent-soft text-accent-700` → `bg-neutro-bg text-neutro-fg`.

## Mais de Clientes (desk)

1. **The icon tile is 64px with a 32px glyph.** It is the biggest object on the screen.
   - Source: `components/shell/NavHub.tsx:146` (`md:size-16 ... md:[&_svg]:size-8`).
   - Fix: `md:size-16` → `md:size-11`, and `md:[&_svg]:size-8` → `md:[&_svg]:size-[22px]`.
2. **Card text is too big, and descriptions are cut.**
   - Problem: titles are 17px bold and descriptions 15px. Three descriptions end in "…": Tarefas "sem ninguém…", Planos "aplicar a cada…", Etapas "os motivo…".
   - Source: `components/shell/MaisDaArea.tsx:101`, `:110`.
   - Fix: `md:text-[17px]` → `md:text-[15px]`, and the description `text-[15px]` → `text-[13px]`. At 13px they fit in two lines.
3. **The search field is 48px tall with 15px text.**
   - Source: `MaisDaArea.tsx:143` (`h-12`, `md:text-[15px]`).
   - Fix: add `lg:h-9 lg:text-sm`.
4. **Duplicate icons.**
   - Problem: Prospecção and Etapas do funil are both a blue Funnel; Chamadas and Campanhas de ligação are both a green Phone.
   - Source: `lib/navigation/catalogo.ts:165,549,358,370`.
   - Fix: Prospecção → `MagnifyingGlass`, Campanhas de ligação → `PhoneOutgoing`.

## Empresas, Pessoas, Importações, Propostas, Comandas

Not reviewable: the modules are off in this demo company and the routes return 404. Side note, outside the group: the 404 card says "Voltar pra Inbox", which uses the English "Inbox" and the informal "pra" (`app/not-found.tsx`, also `app/403/page.tsx`).

---

## Opinions (debatable, last)

- (opinion) Tags open the funnel card, above the person. DESIGN 29.2 says the card "abre pela pessoa", and in the demo the tags repeat the deal title ("Limpeza" over "Limpeza"). Move the tag row under the value, or turn it off by default in Campos do cartão (`KanbanCard.tsx:210-229`, `lib/kanban/campos-do-cartao.ts`).
- (opinion) Two blue primaries on every screen: "+ Criar" in the top bar (with glow) and the page primary about 60px below it (`components/nautilus/BotaoCriar.tsx`). Drop the glow, or make "+ Criar" `outline` on desktop.
- (opinion) Produtos repeats "IA pode citar" on all seven rows (`products/_client.tsx:650`). One column header would do.
- (opinion) Chamadas shows the "Campanhas de ligação" header button and a card with the same title and its own "Criar campanha" in the same viewport. Keep only the card.
- (opinion) At 1366 the funnel's fifth column shows as an 8px sliver at the right edge (the 1.224-scale board screenshot (scratchpad, not versioned)), which looks like a rendering glitch. A right-edge fade would read as "more to scroll".

## Top 10 fixes that most improve breathing room

1. Funnel card footer: owner as a disc only, and the age never on a line of its own (`KanbanCard.tsx:463-481`, `OwnerBadge.tsx`).
2. Funnel card padding `p-3.5` → `p-4`, and card gap `gap-2.5` → `gap-3` (`KanbanCard.tsx:182`, `StageColumn.tsx:308`).
3. Paused row "Sem resposta · Retomar · Encerrar", with no truncation and no repeated word (`ReactivationSlot.tsx:61-69`).
4. Breadcrumb in the flow at 13px, and the duplicate back links removed (`CabecalhoDaTela.tsx:280`, `planos/_client.tsx:193`, `campanhas/_client.tsx:313`).
5. Segmented rail at 36px, so every toolbar row has one height (`segmentado-classes.ts`); "Visões" and the Contatos chips on the shared 36px chip (`VisoesSalvas.tsx:66`, `contacts/_client.tsx:278`).
6. Mais: 64px tiles → 44px, titles 17 → 15px, descriptions 15 → 13px, search 48 → 36px (`NavHub.tsx:146`, `MaisDaArea.tsx:101,110,143`).
7. Produtos: name and price 20 → 15px, icon tile 44 → 40px, neutral banner (`products/_client.tsx:497,589,611,640`).
8. Tarefas: titles 16/700 → 14/600, and no red pill per row inside "Atrasadas" (`ListaDeTarefas.tsx:136-139,178`).
9. Funnel column header: name, total and cards on one left edge, and the count flush right (`StageColumn.tsx:221,242-276,282,413`).
10. Prospecção: 36px step pills with a soft current step, the second option no longer clipped, and a reason under the disabled button (`IndicadorDePassos.tsx:130-134`, `prospecting/_client.tsx:933,1080`).
