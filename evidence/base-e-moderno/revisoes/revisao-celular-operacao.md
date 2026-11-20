# Visual review, lote 5: operation screens on mobile (390px), 19/11/2026

## Scope and method

- **Group:** the 64 screens in `auditoria-3/cel/` that are not `ajuste*`, ajustes, equipe-da-empresa, convidar, extensoes, dados-externos or lgpd.
- **Not reviewable:** empresas, pessoas, importacoes, propostas and comandas return "404" (module off). See M10 for what that does on the phone.
- **Units:** the captures are 780x1688, so they are 390x844 at device scale 2, not scale 1. Every px below is a CSS px (image px ÷ 2).
- **Live probe:** I measured the same 64 routes with Playwright (390x844, `isMobile`, touch, account `marina.sorriso@exemplo.test`) on the dev server at :3000, between 12:28 and 12:32. It recorded:
  - overflow;
  - touch targets, including the 44px `::after` of `ds-alvo-44`;
  - fields under 16px;
  - ellipsis cuts;
  - font-size inventory;
  - the last content against the bottom bar at the end of the scroll;
  - CLS sources.
- **Probe files:** the scripts are `scratchpad/medir-cel.mjs` and `medir-cel-2.mjs`. The data is in `scratchpad/medida-cel.json` and `scratchpad/cel-fim/sonda.json`. Fresh captures of 13 screens are in `scratchpad/cel-agora/`.
- **The code changed during the review:**
  - The captures were taken at 12:13.
  - Commit `6bc142ca1` (lote 5 base) landed at 12:24.
  - About 316 files are still uncommitted and are being edited by another session (evolution, inbox, audit, KanbanCard, equipe, tasks…).
  - I re-checked every finding against the working tree at about 12:45. Problems that are already gone are listed once, in "Fixed since the capture", and are not repeated.
- **Date fields:** the native date fields show `mm/dd/yyyy` because the audit browser had no locale. A pt-BR phone shows dd/mm, so I do not report this.
- **Desktop findings:** I skimmed the three `revisao-*.md` files and repeat a desktop finding only where it is worse on 390px.
- **Not done:**
  - I did not edit any repository file.
  - I did not write the vault "Diário de Conteúdo" entry, because the brief forbids editing files.
  - A second CLS run after the in-flight fixes timed out, because the shared dev server was overloaded.

---

## The three findings from `relatorio.json`, diagnosed

### casos (cel): `aria-valid-attr-value` on `#radix-…-trigger-voce`

- **Cause:**
  - On the phone, the three lanes switch with Radix `Tabs` (`app/app/ai/cases/_components/CaseList.tsx:156-171`), but no `TabsContent` exists.
  - The lanes are plain `<section>`s outside `<Tabs>` (`:183-197`).
  - Radix still writes `aria-controls="radix-…-content-voce"` on each trigger, and that id is not in the DOM.
  - axe flags only the selected trigger, because unselected tabs are exempt.
- **Fix:**
  - Give each lane `id={"coluna-" + c}`, `role="tabpanel"` and `aria-labelledby`.
  - Pass `aria-controls={"coluna-" + c}` to each `TabsTrigger`. Radix spreads the caller's props after its own, so this overrides its value.
  - Simpler alternative: replace these `Tabs` with `ControleSegmentado`, which has no panel contract.
- **Same block, mobile only:** the third lane tab ("Concluídos 0") sits outside the screen.
  - The scroller shows 356 of 473px, and nothing hints that a third lane exists.
  - Fix: use short labels on `max-md` ("Com você", "Com o cliente", "Concluídos") so the three fit in 358px.

### alertas (cel): CLS 0.167

- **Measured shift (one layout-shift entry, 0.167):**
  - The "Lembrete de caso parado" card (y 704, 140px) was pushed out of the viewport when the list arrived.
  - In the same entry, the header action group grew from 50 to 102px, so the WhatsApp button jumped 52px to the left.
- **Cause 1:**
  - The skeleton reserves 4 × 92px (`app/app/ai/inbox/_components/AgentInboxList.tsx:240-245`), which is the desktop row height.
  - At 390px each alert is about 250px: the title wraps beside the badge and the body runs 5 lines. Four alerts take about 1,000px and push down whatever comes after them.
- **Cause 2:**
  - "Marcar todos resolvidos" only mounts in the header once the list has items (`podeResolverTodos`, `AgentInboxList.tsx:136-153`).
  - It therefore appears late and shoves the WhatsApp button.
- **State:**
  - The uncommitted working tree already removes cause 1. It moves the reminder into the list as `depois`, renders it only after loading (`AgentInboxList.tsx:279`, `app/app/ai/inbox/page.tsx`), and puts the filters on one scrolling row.
  - Cause 2 is still there.
- **Fix for cause 2:**
  - Mount the header button whenever `canResolve && tab === "open"`.
  - Use `disabled={isLoading || itens.length === 0 || resolveAll.isPending}`.

### evolucao-da-ia (cel): CLS 0.284

- **Measured shift:** at about 2.0s, the grid "O que aprendeu…" moved from y 244 to y 581, which is 337px.
- **Cause:**
  - `ResumoNoCelular` holds the four phone-only summary cards (`md:hidden`).
  - It was rendered only once `payload` existed (`{payload ? <ResumoNoCelular …/> : null}`), so 337px appeared above the content after the fetch.
- **State:**
  - The uncommitted `app/app/ai/evolution/_client.tsx` now always renders it, with skeleton digits inside the sentences.
  - That is the right fix. Re-run the audit once it lands.
- **Leftover in the same block:** the sentences are 22px bold. See the evolucao-da-ia entry below.

---

## Problems shared by many mobile screens

**M1. Body text on the phone is 15px, not the 16px floor.**
- **Probe:**
  - 16px text is almost absent: one node per screen on most screens.
  - 15px is the real body size. Contatos has 57 nodes at 15px and 1 at 16px, Radar 47 and 0, Faturamento 49 and 0, Atividades 219 and 1.
- **Cause:**
  - The lote 5 rule ("17 vira 15") was written as `text-[15px] lg:text-sm`, which also lowers the phone.
  - That pattern appears 304 times. There are 398 `text-[15px]` in 178 files under `app/` and `components/`.
  - The same applies to the segmented option (`components/ui/segmentado-classes.ts:24`) and to the EmptyState headline and subcopy (`components/empty/EmptyState.tsx:57-60`).
- **Fix:**
  - Run a codemod: `text-[15px] lg:text-sm` → `text-base lg:text-sm`.
  - In `opcaoSegmentada`, `text-[15px]` → `text-base`.
  - If the owner wants 15px on the phone, change DESIGN.md 29.1 instead. Fields must stay at 16px (M2) either way.

**M2. Fields under 16px make the iPhone zoom in on focus.**
- **resultados:** the "72" silence-hours input is 12px.
  - Source: `app/app/metrics/_components/AtritoPanel.tsx:123` (`h-7 w-20 text-xs`).
  - Fix: `h-11 w-20 text-base lg:h-7 lg:text-xs`.
- **campanha-nova:** three native selects are 14px: "Enviar pelo número", "Com negócio no funil" and "Na etapa".
  - Source: `app/app/campaigns/new/_client.tsx:402` and its siblings near `:580`.
  - Fix: `text-sm` → `text-base lg:text-sm`.
- **ficha:** the "Escolha o vendedor dono" select is 14px and 36px tall.
  - Source: `components/contacts/CartaoDaCarteira.tsx:111` (`h-9 … text-sm`).
  - Fix: `h-11 text-base lg:h-9 lg:text-sm`.
- **agente-novo:** the instructions textarea is 12px monospace.
  - Source: `app/app/ai/agents/[id]/_components/AgentForm.tsx:1303` (`font-mono text-xs`).
  - Fix: `font-mono text-base lg:text-xs`.
- **memoria:** the "Documento da casa" textarea is 15px.
  - Source: `app/app/ai/memory/_client.tsx:205`.
  - Fix: `text-[15px]` → `text-base`.

**M3. Empty-state text runs to the card edge.**
- **Where:** every `<Card><EmptyState/></Card>`. That covers roteadores, sugestoes-da-ia, chaves-de-ia, revisao-de-conversas, chamadas, conhecimento, automacoes, skills and anuncios-meta.
- **Measured:**
  - Roteadores: the subcopy spans x 18–372 inside a card at x 16–374, so the side padding is 2px.
  - Sugestões: the text spans x 19–371.
  - Chaves: the side padding is 6px.
- **Cause:**
  - `Card` has no padding, and neither does the `EmptyState` root (`EmptyState.tsx:50`, `flex flex-col items-center justify-center py-10 text-center`).
  - `max-w-md` (448px) never applies at 358px.
- **Fix:** `py-10` → `px-5 py-10` on the root. That is one line for nine screens.

**M4. Two solid blue "+" buttons on almost every screen.**
- **What:**
  - The page action in the header is a 44px solid blue circle with "+". It comes from `BotaoDoCabecalho` in `components/nautilus/CabecalhoDaTela.tsx:122`, default variant.
  - The bar's "Criar" (`BotaoCriar flutuante`, `components/nautilus/MenuNovo.tsx`, `BarraInferiorNova`) is another solid blue "+" circle about 640px lower.
  - Same glyph, same colour, two different actions: "Nova conversa" in the header, the create-anything menu in the bar.
- **Seen on:** conversas, contatos, quadro, tarefas, produtos, chamadas, agenda, automacoes, agentes, conhecimento, memoria, roteadores, chaves-de-ia, faturamento and planos-de-tarefa. Planos has a third blue fill in its empty card.
- **Fix:**
  - In `BotaoDoCabecalho`, add `max-md:bg-surface max-md:text-accent-700 max-md:shadow-sm max-md:hover:bg-surface-elevated`.
  - The bar "+" then stays the only solid blue on the phone.

**M5. Scrolling rails cut words at both ends, with no cue.**
- **Right edge:** the header tab rail ends in half words: "Respostas ráp", "C", "Con", "Char", "Faturan", "Mai".
- **Left edge:** after the rail centres the active tab, it starts in half words: "at da equipe", "low-ups", "tatos", "unil", "s".
- **Where:** respostas-rapidas, conexoes, tarefas, produtos, ia, casos, uso-de-ia, skills and faturamento.
- **Same defect in other rails:**
  - the contatos filter chips ("Pes…");
  - the agenda day strip and person chips;
  - the automacoes sub-rail ("Contatos rec…").
- A half word reads as a broken layout, not as "there is more".
- **Source:** `trilhoSegmentado` (`components/ui/segmentado-classes.ts:18`) and the centring effect in `CabecalhoDaTela.tsx:190-197`.
- **Fix:**
  - Add a fade on `max-md`: `[mask-image:linear-gradient(to_right,transparent,#000_20px,#000_calc(100%-20px),transparent)]` together with `scroll-px-5`.
  - In the effect, align the active option to the left edge instead of centring it: `trilho.scrollLeft = alvo.offsetLeft - 20`.

**M6. Stacked segmented rails push the content down.**
- **execucoes:** four rails plus a sentence come before the list. The card starts at y 422, half of the 844px viewport.
  - Source: `app/app/ai/runs/_components/ExecucoesDeIa.tsx:239` (sentence) and `:260-300` ("Todas / Só as falhas", "Sem grupo / Por tipo").
  - Fix: on `max-md`, turn the two lower rails into two `Select` pills on one row ("Mostrar: todas", "Agrupar: por tipo"), the pattern of "Agente: todos" on Uso. Put the sentence under them in `text-[13px]`, or `max-md:sr-only`.
- **alertas:** four rails (IA tabs, Casos/Alertas, Abertos/Resolvidos, gravidade). The first alert starts at y 402.
  - The working tree already joins the last two on one scrolling row. Check again after that lands.
- **automacoes:** "Automações" is active twice, one rail on top of the other (parent tab and sub-tab).
  - Source: `app/app/webhooks/_components/WebhooksClient.tsx:73`.
  - Fix: rename the sub-tab "Fluxos".

**M7. KPI numbers are 40px on the phone, and money beside them is 24px.**
- **Sizes:**
  - `app/interface-nova.css:424-433`: under 48rem, `.ds-numero-grande` grows to 40px (desktop uses 36px).
  - `[data-comprido]` drops to 24px/400.
- **In 170px-wide cards:**
  - Início shows "0 | 18 | 2" at 40px next to "R$ 21.300" at 24px.
  - Radar shows "119 | 1 | 4" next to "R$ 111.710".
  - Acompanhar shows "0" next to "US$ 0,00".
  - Uso has 6 numbers at 40px.
- **Labels:**
  - The labels are 15px/600, so they wrap to two lines: "Novos contatos / hoje", "Esperando / resposta", "Passou para uma / pessoa", "Custo por / negócio".
  - Each card is about 155px tall for one number.
- **Fix:**
  - On mobile, 40px → 32px, and comprido 24px/400 → 26px/300, so the numbers keep one typeface weight.
  - In `components/nautilus/CartaoDeNumero.tsx:53`, the label `text-[15px] font-semibold` → `max-md:text-sm max-md:font-medium`.

**M8. Text under the 12px floor.**
- **Bottom bar labels are 11px on every screen.**
  - Source: `components/nautilus/MenuNovo.tsx` (`BarraInferiorNova`, `text-[11px]`).
  - At 12px, "Conversas" still fits the 70px slot.
  - Fix: `text-[11px]` → `text-xs`.
- **chat-da-equipe:** DM initials are 11px inside 44px discs.
  - Source: `components/equipe/FotoDaPessoa.tsx:26`.
- **atividades:** the "Por dia" chart axis (dates and counts) is 10px.
  - Source: `SerieDiaria`, `app/app/activities/_components/ActivityReportClient.tsx:68+`.
  - Fix: `text-xs`.
- **Still present from desktop:**
  - the conversation-row owner chip: 8px initials, 10px name (`components/kanban/OwnerBadge.tsx:64,89,98,106`);
  - funnel-card text at 10–11px.

**M9. Small touch targets with no 44px hit area.**
- **quadro (funnel card):**
  - Measured: tag pills are buttons 18px tall ("Limpeza + clareamento" 141x18), "Retomar" and "Encerrar" are 57x19, the message preview link is 20px tall, and the stage "select all" checkbox is 16x16.
  - Sources: `components/kanban/KanbanCard.tsx:~225`, `ReactivationSlot.tsx:73-100`, `ConversaSlot.tsx`, `StageColumn.tsx`.
  - Fix: on `pointer-coarse`, make the tags plain text (the card already opens the deal), and give the reactivation row `max-md:min-h-11` buttons.
- **tarefas:** the deal link under each task ("Ortodontia", "Implante") is 20px tall.
  - Source: `app/app/tasks/_components/ListaDeTarefas.tsx`.
  - Fix: add `ds-alvo-44`.
- **prospeccao and campanha-nova:** native checkboxes and radios are 13x13. The "Enviar por" radio labels are 88x20 and 62x20.
  - Source: `campaigns/new/_client.tsx:326,334,453,484,494` and the checkboxes in `app/app/prospecting/_client.tsx`.
  - Fix: `size-5 accent-[var(--color-accent-500)]` on the inputs, and `inline-flex min-h-11 items-center gap-2` on the labels.
- **inicio:** "Ver tudo" is 53x20, and the five live-activity rows are 23px tall.
  - Source: `components/nautilus/AtividadeAoVivo.tsx:57,114`.
  - Fix: `max-md:min-h-11 max-md:inline-flex max-md:items-center`.
- **nuvemshop:** the "Detalhes para quem instalou o sistema ›" summary is 18px tall.
  - Source: `app/app/integrations/nuvemshop/page.tsx`.
  - Fix: `min-h-11`.
- **Checked and fine:** Dia/Semana/Mês, the conversation chips, the contact and task checkboxes, the product rows and the kanban "…". They are 32–36px or smaller on screen but reach 44px through `ds-alvo-44` or the row.

**M10. A 404 inside the app drops the whole shell.**
- **Problem:**
  - On empresas, pessoas, importacoes, propostas and comandas, the 404 card renders with no top bar and no bottom bar.
  - On the phone, the only ways out are "Voltar" and "Voltar pra Inbox".
- **Source:** only `app/not-found.tsx` exists. There is no `app/app/not-found.tsx`.
- **Fix:** add `app/app/not-found.tsx` that renders the same card inside the app layout, so the bar stays. The wording problem is already in the desktop review.

**Checked and fine: the bottom bar does not collide at the end of the scroll.**
- At maximum scroll, the last content ends about 12–16px above the bar on every screen I captured (`scratchpad/cel-fim/*-fim.png`).

---

## Screen by screen (cel)

### inicio
1. **Live-activity rows.**
   - The five rows all read "Sugestão de retomada venceu sem decisão · Restaura…": the 15px text is cut at 242px, exactly where the deal name starts.
   - Only the cut part tells the rows apart, so they look identical.
   - Source: `components/nautilus/AtividadeAoVivo.tsx:114-121` (`truncate`).
   - Fix: put the deal first ("Restauração · retomada venceu sem decisão"), or use `max-md:line-clamp-2`.
2. KPI cards: see M7. "Ver tudo" and the rows are under 44px: see M9.

### inicio-semana
- Same as inicio. No other defect.

### radar
1. **"além do prazo da etapa" badge.**
   - In the "Em risco" card the badge ends at x 375, while the card ends at x 374. That leaves 0px of padding, plus 1px of overflow.
   - Source: `app/app/radar/_components/RiskRadarList.tsx:322` (`whitespace-nowrap`).
   - Fix: `t("além do prazo")` on mobile, or drop `whitespace-nowrap`.
2. **"Sem próximo passo" rows.**
   - The second line is cut at 206px, and the cut removes the owner and part of the days: "Limpeza · Novo contato · parado há 11 dias · Lucas".
   - Source: `RiskRadarList.tsx:612` (`truncate`).
   - Fix: `truncate` → `line-clamp-2`.
3. KPIs: see M7.

### conversas
1. **The list starts at y 346.**
   - Five control rows sit above it: title, tab rail, search, queue and chips. The list gets 420px of the 766px above the bar.
   - Source: `components/inbox/InboxFilters.tsx:626-690` (the chip row).
   - Fix: on `max-md`, move "Não lidas" and "Grupos" into the "Filtros" sheet as toggles, and drop the chip row. That saves 44px.

### conversas-todas
1. **The preview is cut by 3px.**
   - "Posso remarcar minha consulta?" shows as 206 of 209px, because the unread badge and the phone-only chevron take the width.
   - Source: `components/inbox/ConversationListItem.tsx:509` (`CaretRight … md:hidden`).
   - Fix: remove the chevron, since the whole row is the link. The preview gains 26px.
2. The owner chip at 8/10px: see M8.

### chat-da-equipe
1. **"Canais" and "Mensagens diretas" are 20px/600.**
   - That is above the 18px card-title ceiling. Two 20px headings sit over four rows.
   - Source: `app/app/equipe/_lista.tsx:34` (`text-xl`, mobile part).
   - Fix: `text-xl` → `text-lg`.
2. **DM avatars are 44px with an 11px initial.**
   - Source: `_lista.tsx:218` (`h-11 w-11`) and `components/equipe/FotoDaPessoa.tsx:26`.
   - Fix: `size-10` with `text-sm` initials.
3. **"Ver arquivados" floats about 190px below the last card.**
   - Source: `_lista.tsx:127` (the `<nav>` is `flex-1`).
   - Fix: `flex-1` → `md:flex-1`.
4. CLS is 0.07, below the 0.1 limit: the "Mensagens diretas" card rose 120px when the channels arrived.

### respostas-rapidas
- No mobile-specific defect. The tab rail is cut on the left (M5).

### respostas-rapidas-nova
- No mobile-specific defect. The desktop findings still apply ("Choose File" and the three help lines).

### conexoes
1. **The header "+" is 48px.** Every other screen uses 44px.
   - Source: the `MenuDeConectar noCabecalho` trigger in `components/connections/` does not use `BotaoDoCabecalho`.
   - Fix: use `BotaoDoCabecalho icone={Plus}`.
2. Two blue "+" buttons: see M4.

### conexoes-oficial
- No mobile-specific defect besides M4. The tab style shown in the capture is already fixed (see the end).

### conexoes-modelos
- No mobile-specific defect.

### nuvemshop
- See M9 (the summary is 18px tall).

### contatos
1. **Each contact is its own card, 120–150px tall: about 3.5 contacts per screen.**
   - Desktop rows are 53px. The name row is held at 44px, the phone sits under it, and the origin pill wraps to its own line ("Instagram").
   - Source: `components/contacts/ContactsTable.tsx:397` (card), `:440` (name `max-md:min-h-11`), `:460` (phone `basis-full`), `:470-482` (tags and origin).
   - Fix:
     - Make the whole card the link (`after:absolute after:inset-0` on the name link) and drop `min-h-11` on the name.
     - Let the origin pill share the tag row.
     - That gives about 96px per contact, so 6 per screen.
2. **"Selecionar todos os contatos visíveis" floats alone,** with about 40px of empty space above and below it (y 296–340).
   - Source: `app/app/contacts/_client.tsx:620-628`.
   - Fix: show it only once the first checkbox is ticked, inside the bulk bar.
3. The filter chip row is cut ("Pes…"): see M5.

### ficha
1. **The profile header takes 62% of the first screen.**
   - It holds an 80px avatar, a 24px/700 name, the phone, the tags and three 48px round actions. The first card starts at y 520.
   - Source: `app/app/contacts/[id]/_client.tsx:664` (`size-20`) and `:673` (`text-[24px]`).
   - Fix: `size-20` → `size-16`, and `text-[24px]` → `text-[22px]`.
2. The "vendedor dono" select is 36px tall at 14px: see M2.

### funis
1. **The page title is cut to "Cli…".**
   - Only 63 of the title's 103px show, because "Importar planilha" and "Criar funil" keep their labels in the header.
   - Source: `app/app/kanban/_client.tsx:477-484` (a plain `Button`) and `app/app/kanban/_components/ImportarLeads.tsx:92-94`. Neither uses `BotaoDoCabecalho`.
   - Fix:
     - Use `<BotaoDoCabecalho icone={Plus} rotulo={t("Criar funil")} …/>`.
     - On `max-md`, move "Importar planilha" under the list as an outline button (`max-md:hidden` in the header).

### quadro
1. **The "Visões" icon (layers) sits alone on its own 44px row** (y 290–334).
   - The stage strip starts at y 346 and the first card at y 480.
   - Source: `components/kanban/FilterBar.tsx:734` (`VisoesSalvas` wraps to a new line).
   - Fix: on `max-md`, put "Visões" inside the settings sheet behind the sliders icon next to "Funil: Pacientes".
2. **Three blue-50 "active" pills are stacked within 240px:** the "Funil" tab, "Quadro" and the "Novo contato 64" stage chip.
   - Fix: give the stage chip the plain active style (`bg-surface font-semibold text-foreground shadow-xs`).
3. Card targets of 16–20px: see M9.

### tarefas
- In the working tree the screen has changed a lot. It now has "Responsável: Todas", the refresh button and "Planos de tarefa" on one row, and no red pills.
- What is left: the deal links are 20px tall (M9).

### planos-de-tarefa
1. **"Planos de tarefa" is written three times within 330px:**
   - the inline breadcrumb "Clientes › Planos de tarefa";
   - "‹ Tarefas";
   - the 18px h2.
   - Source: `app/app/tasks/planos/_client.tsx:193-208`.
   - Fix: `max-md:sr-only` on the h2, and remove "‹ Tarefas" (desktop X4).
2. Three blue fills: the header "+", "Criar o primeiro plano" and the bar "+". See M4 and desktop item 1.

### produtos
1. **Long names are cut.**
   - "Tratamento de c…" shows 148 of 158px, and "Aparelho ortodô…" 148 of 165px.
   - Source: `app/app/products/_client.tsx:636` (`truncate`).
   - Fix: `max-md:line-clamp-2 max-md:whitespace-normal`.
2. **The search placeholder is cut:** "Buscar por nome, código ou mar".
   - Source: `products/_client.tsx:438`.
   - Fix: on mobile, `t("Buscar produto")`, and keep the full text in `aria-label`.

### chamadas
1. **The empty "Últimas ligações" card is 395px tall** (y 176–571), and it pushes the four KPI cards below the fold.
   - It is also the source of a CLS of 0.089: the KPI grid jumps 185px up when the skeleton turns into the empty state.
   - Source: `app/app/calls/_client.tsx` (list card before the KPI grid).
   - Fix: on `max-md`, put the KPI grid first (`max-md:order-first`).
2. The empty text touches the card edge: see M3.

### campanhas-de-ligacao
1. The screen name appears three times: breadcrumb, "‹ Ver as chamadas" and h2.
   - Source: `app/app/calls/campanhas/_client.tsx:313-325`.
   - Fix: same as planos.

### prospeccao
1. **The step chip "1 de 3 · Encontrar" is grey `bg-neutro-bg` on the grey page.**
   - It reads as disabled. The other dropdown pills on the page background are white with a shadow ("Responsável", "Tag: todas").
   - Source: `components/nautilus/IndicadorDePassos.tsx:67`.
   - Fix: `bg-neutro-bg` → `bg-surface shadow-xs`. Keep grey only inside cards.
   - The same chip appears on campanha-nova and agente-novo.
2. The checkboxes are 13px: see M9.

### mais-de-clientes
- No mobile-specific defect: 56px rows, 40px tiles, 16/600 titles.

### agenda
1. **Five control rows before the first appointment:**
   - the tabs, the Google notice, the day strip, the person chips, and "Hoje" with Dia/Semana/Mês.
   - Then come the KPIs. The first appointment is at y 530, so 63% of the first screen is controls.
   - Fix: on `max-md`, turn the "Agenda do Google indisponível" card (`app/app/agenda/_components/CartaoDaConexaoGoogle.tsx`) into the status dot of the header (the `conexoes` slot of `CabecalhoDaTela`).
2. **The day strip shows a 12px white sliver** of the previous day's pill to the left of "qui 19". It looks like a rendering glitch.
   - The sliver is still there in the fresh capture.
   - Source: `components/agenda/FaixaDeDias.tsx:67` (rail) and `:43-48` (centring).
   - Fix: the M5 fade, with the snap to a pill start.
3. **The person chips overflow by 33px.** Only "B" and a sliver of "Bia" show.
   - Source: `components/agenda/FiltroDePessoas.tsx`.
   - Fix: chip `px-3` → `px-2.5` and `gap-2` → `gap-1.5`, so four people fit in 358px.
4. **A list row is cut by 8px:** "Avaliação · Aguardando confirma…" (212 of 220px).
   - Source: `components/agenda/ListaDoDia.tsx`.
   - Fix: `line-clamp-2`.
5. **The empty half-hour slots in the grid are 24px tall** (309x24).
   - Source: `components/agenda/GradeDaAgenda.tsx:45` (`ALTURA_DA_HORA = 48`).
   - Fix (opinion): 88px per hour on touch, or accept it because the booking panel lets you change the time.

### avisos-de-agendamento
1. **"Salvar" is an icon-only, pale-blue check circle in the header.**
   - It is disabled, and on the phone nothing says what it does or why it is off.
   - Source: `app/app/agenda/avisos/_components/AvisoDeAgendamento.tsx:220-230` (`max-md:w-11 max-md:px-0`, `Check md:hidden`).
   - Fix: keep the "Salvar" text on mobile, since it is the screen's only action (drop `max-md:sr-only`). The reason is already in the `title` (`:218`); show it as a 13px line under the form when the button is disabled.

### campanhas
- No mobile-specific defect.

### campanha-nova
- See M2 (14px selects), M9 (13px radios and checkboxes) and the grey step chip (prospeccao 1).

### automacoes
- See M6 ("Automações" twice) and M5 ("Contatos rec…").

### automacao-modelo
1. **The floating "Adicionar caixa" covers the third box.** It hides "vence em 1 dia" (y 700–740).
   - Source: `app/app/webhooks/automacoes/[id]/_components/CanvasDaAutomacao.tsx:769` (`absolute bottom-4 left-4`).
   - Fix: on mobile, pass `fitViewOptions={{ padding: { top: 0.1, bottom: 80 } }}`, or move the button into the editor's header card next to the flow icon.
2. **The title is cut:** "Faltou ao horário, chama para re…". The title row is shared with the back chevron, while "Não salvo" and the buttons sit on the next row.
   - Source: the editor header in `CanvasDaAutomacao.tsx`.
   - Fix: `line-clamp-2` on the title.
3. **A raw variable is on screen:** "Remarcar com {{contact.name}}" inside the action box.
   - Fix: render variables as the same chips used in the message editor ("Nome").

### ia
- No mobile-specific defect.

### agentes
1. **Each agent card is about 190px tall:**
   - a 44px tile, the name, the model, "Rascunho" on its own line, "Só responde · Prioridade 0", and a full-width grey "Editar" button.
   - About 3.5 agents fit per screen.
   - Source: `app/app/ai/agents/_components/AgentCard.tsx:166-200`.
   - Fix:
     - Put the badge inline at the end of the model line.
     - Make the card the link.
     - On mobile, show the action buttons only when there are two (the "Testar" case).
     - Tile `size-11` → `size-10`.

### agente-novo
- See M2 (the 12px instructions field) and the grey step chip (prospeccao 1).

### acompanhar
- See M7. The working tree already renamed the sub-tab "Resumo".

### execucoes
- See M6.
- The fresh capture showed a skeleton still loading, but the dev server was overloaded at that moment, so I am not reporting it.

### uso-de-ia
1. **The filter pills wrap:** "Período: últimos 30 dias" sits alone on a second row (y 440–484).
   - Fix: make the filter row a scrolling row (`flex-nowrap overflow-x-auto`, with the M5 fade), or label it "30 dias".
2. See M7: "US$ 0,00" at 40px in "Orçamento do mês", and 40px or 24px in the KPI cards.

### follow-ups
1. **The first model card breaks its layout.**
   - "Consulta · retomar quem sumiu na marcação" drops the text under the icon, so the card is 70px tall.
   - The other three cards keep the icon beside the text and are 56px.
   - Source: `app/app/ai/followups/_components/FlowsList.tsx:176-179` (`flex-wrap`, and the `<span>` has no `min-w-0 flex-1`).
   - Fix: add `min-w-0 flex-1` to the span and `basis-full pl-[34px]` to the "Já instalado" badge.

### conhecimento
1. **The green "Pronto para preparar material" panel is 140px tall** on the phone, 17% of the screen. That is worse than on desktop (desktop item 1).
2. See M3.

### revisao-de-conversas
1. **A 6-line intro (y 238–415) comes before the card.**
   - Source: `app/app/ai/knowledge/revisao/page.tsx`.
   - Fix: `max-md:line-clamp-3`, with the rest in a `<details>` "Como funciona".
2. **The empty-state button is a blue primary ("Ver os materiais").** The sibling tab Conhecimento uses a grey secondary for the same role.
   - Fix: `primary` → `secondary`.

### memoria
- See M2 (the 15px textarea).
- "Publicar versão" is disabled with no reason given (desktop finding).

### casos
- See the aria diagnosis at the top, including the hidden third lane.

### alertas
- See the CLS diagnosis at the top, and M6.

### aviso-no-whatsapp
1. **Two warning cards in a row** (y 254–608) push the form down to y 624.
   - Source: `app/app/ai/cases/avisos/_components/AvisoNoWhatsApp.tsx`.
   - Fix: one card with both items as a two-line list. Keep "Ir para Conexões" as its only link.

### sugestoes-da-ia, roteadores, chaves-de-ia
- Only M3.

### skills
- No mobile-specific defect beyond the desktop findings (raw slug, card inside a card).

### modelos-de-ia
- No mobile-specific defect.

### resultados
1. **The header select reads "Todos os atende…".**
   - Source: `app/app/metrics/_components/MetricsClient.tsx:84-88`.
   - Fix: on mobile, show "Equipe" when the value is "all".
2. **The "Atrito" row breaks apart.**
   - The 44px input "72" sits in the middle of a 13px sentence, "horas sem resposta." drops to the next line, and the baselines do not match. The input is also 12px (M2).
   - Source: `AtritoPanel.tsx:120-130`.
   - Fix: on mobile, put the sentence on one line, and below it a row with the input (`w-24 text-base`) and "horas".

### painel
1. **"Esperando" is the only one of 8 tiles whose label is an amber badge.** The others have plain labels, so the number sits lower.
   - Source: `app/app/painel/page.tsx:305`.
   - Fix: use a plain label with an amber dot, the treatment the Agenda "A confirmar" tile now has.

### anuncios-meta, resultado-por-campanha, honorarios, mais-de-resultados
- No mobile-specific defect (besides M7 on resultado-por-campanha).

### anuncios-google
- Fixed since the capture (see the end).

### atividades
1. **Horizontal overflow.**
   - The "Quem fez" and "O que foi feito" cards are 394px wide from x 16, so they end at x 410: 36px past the gutter and 20px past the screen. The count "335" is cut off.
   - Source: `app/app/activities/_components/ActivityReportClient.tsx:211` (`grid gap-4 lg:grid-cols-2`).
   - Cause: with no explicit column, the implicit `auto` track takes the min-content of the `w-2/5 truncate` label (`:369`). A percentage width resolves to the content width when the track is sized.
   - Fix: `grid gap-4 lg:grid-cols-2` → `grid grid-cols-1 gap-4 lg:grid-cols-2`.
2. **The page is about 31,000px long (36.9 screens):** "Linha do tempo da operação" renders all 335 events.
   - Fix: render 20 and add "Ver mais".
3. The axis is 10px: see M8.

### historico
1. **Raw codes are shown as content:**
   - "d4134665";
   - "attendant.presence_started";
   - "attendant_availability:d4134665";
   - "last_heartbeat_at: 2026-11-16T18:18:03.468+00:00";
   - "ai_agents:88a2709a".
   - They are in monospace and wrap inside 150px.
   - Source: `app/app/audit/_client.tsx`. The file has about 194 lines in flight right now, so check again after that lands.
   - Fix: show the action label, name the resource, and move the payload into a `<details>`.
2. **The "De" and "Até" fields are 173px wide,** and the date-and-time value is clipped at their right edge.
   - Fix: stack them on mobile (`grid-cols-1 sm:grid-cols-2`).

### faturamento
- The grey date bars shown in the capture are fixed. No other mobile-specific defect.

### evolucao-da-ia
1. **The three summary sentences are 22px/700**, and the cost card is 17px.
   - They are the largest text on the screen, above the 18px card-title ceiling.
   - Source: `app/app/ai/evolution/_client.tsx:402` and `:422`.
   - Fix: `text-[22px]` → `text-lg`, and `text-[17px]` → `text-base`.
2. CLS: see the diagnosis at the top.

### agencia
- No mobile-specific defect.

---

## Fixed in the working tree since the 12:13 capture (not counted above)

- **Tabs style:** the white active style is gone. `components/ui/tabs.tsx:66` now uses the blue-50 active style, which affects the inbox queue, Conexão / Modelos da Meta, follow-ups, alertas, casos and sugestões.
- **funis:** the disabled reorder arrows and the "/pacientes" slug are gone, and "Padrão" is a 12px badge.
- **acompanhar:** the second "Acompanhar" became "Resumo".
- **agenda:** "A confirmar" is a plain label with a dot.
- **tarefas:** the toolbar is on one row, the deadline text is red without a fill, and "Responsável:" is shown.
- **produtos:** the tiles and the banner are neutral.
- **atividades:** the two rails are merged into one (`Relatorios.tsx:32`).
- **anuncios-google:** the env names are a list inside "Para quem mantém o servidor" (`app/app/ads/_vazios.tsx:81-93`).
- **faturamento:** the date headers are 12px muted text with no fill (`_lancamentos.tsx:210`).
- **CLS:** the alertas reminder card and the evolucao-da-ia summary are fixed (both in flight; see the top).

---

## Opinions (debatable)

- **(opinion) The bottom bar is glass at 72% white.** At rest, the text underneath stays readable ("9 de 12 vendas da meta" under "Agenda / Clientes"). `data-vidro="forte"` (86%) on the bar's `<ul>` would calm it. Source: `MenuNovo.tsx`, `BarraInferiorNova`.
- **(opinion) Icon-only header buttons with no clear meaning on the phone:** the upload arrow on follow-ups and skills, and the WhatsApp logo on casos and alertas. A short label, or moving the action into a "…", would read better.
- **(opinion) The ficha section titles are grey pills** ("Negócios", "Linha do tempo") of the same shape and colour as the "Agendado" stage badge in the same card. They come from the approved design, so I only mention them.
- **(opinion) The "‹ Contatos" and "‹ Conexões" back rows** repeat the active tab right above them, at a cost of 44px each.

---

## Top 10 for this group (what most improves how the phone screens breathe)

1. **One line in `EmptyState`:** `px-5` on the root (`components/empty/EmptyState.tsx:50`). It stops the text touching the card edge on 9 screens (M3).
2. **Fix the Atividades overflow** with `grid-cols-1` (`ActivityReportClient.tsx:211`), and cut the 37-screen timeline to 20 items plus "Ver mais".
3. **Smaller KPI numbers on the phone:** 40 → 32px, money 24/400 → 26/300, label 15/600 → 14/500 (`app/interface-nova.css:424-433`, `CartaoDeNumero.tsx:53`). This shrinks the cards on Início, Radar, Acompanhar, Uso and Resultados.
4. **Only one solid blue "+" on the phone:** the header action becomes a white circle (`CabecalhoDaTela.tsx:122`, `BotaoDoCabecalho`) (M4).
5. **Fewer stacked controls:**
   - Execuções: two `Select` pills instead of two rails (`ExecucoesDeIa.tsx:239-300`).
   - Conversas: "Não lidas" and "Grupos" into Filtros (`InboxFilters.tsx:626-690`).
   - Quadro: "Visões" into the settings sheet (`FilterBar.tsx:734`).
   - Agenda: the Google notice becomes the header status dot.
6. **Fade and snap on every scrolling rail:** no more half words in the tabs, chips, day strip and people row (`segmentado-classes.ts:18`, `CabecalhoDaTela.tsx:190-197`, `FaixaDeDias.tsx:43-67`) (M5).
7. **Fields at 16px:** Atrito, campaign selects, the vendedor dono select, the agent instructions and the memory document (M2). This stops the iPhone zoom.
8. **Funis title:** use `BotaoDoCabecalho` for "Criar funil" and move "Importar planilha" out of the header on mobile (`kanban/_client.tsx:477-484`). It stops "Cli…".
9. **Denser list cards:**
   - Contatos: the whole card is the link, with no 44px name row (`ContactsTable.tsx:397-482`).
   - Agentes: badge inline and no full-width "Editar" (`AgentCard.tsx:166-200`).
   - Team chat: 20px headings → 18px, 44px avatars → 40px, "Ver arquivados" follows the list (`equipe/_lista.tsx:34,127,218`).
10. **Close the last CLS gap on Alertas and the Casos aria error:**
    - Mount "Marcar todos resolvidos" from the start, disabled (`AgentInboxList.tsx:136-153`).
    - Point each `TabsTrigger` at its lane (`CaseList.tsx:156-197`).
    - Then re-run the audit on alertas and evolucao-da-ia once the in-flight fixes are in.
