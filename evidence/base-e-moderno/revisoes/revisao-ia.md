# Visual review, lote 5: IA group (desktop, light)

Scope: 18 desktop screenshots from `auditoria-3/desk-claro/`. All 18 files were present. `auditoria-3/relatorio.json` does **not** exist, so there are no overflow, CLS or JS numbers here. Measurements are estimated from the 1440x900 screenshots at scale 1. Source lines were read in the worktree `base-e-etapa-1-d81d94`. I did not edit anything.

Three defects are shared by many screens. They are listed once here and referred to below as S1, S2 and S3.

- **S1 Breadcrumb "Mais › tela" is too large and squeezed against the content** (uso-de-ia, aviso-no-whatsapp, sugestoes-da-ia, skills, roteadores, chaves-de-ia, modelos-de-ia). It is 15px (scale says 13px secondary). It is `absolute top-full`, so it floats in the header's bottom gap: about 12px below the tabs and only about 6px above the first card (sugestões: about 4px above the segmented control). Source: `components/nautilus/CabecalhoDaTela.tsx:279`. Fix: `text-[15px]` → `text-[13px]`. Take it out of `absolute` and render it in flow below the title row with `mt-1 mb-4`, or keep it absolute and add `pt-6` to the content when `trilha` exists.
- **S2 Two different segmented-control styles on sibling screens.** Acompanhar, Execuções, Conhecimento, Casos and Chaves use `opcaoSegmentada`: the active option is blue text on a pale blue pill. Follow-ups ("Modelos e fluxos / Fila"), Sugestões ("Aguardando / Decididas") and Alertas ("Abertos / Resolvidos") use shadcn `Tabs`: the active option is black semibold on a white pill. On Alertas both styles sit side by side in the same row, at different heights (about 36 vs 42px). Source: `components/ui/tabs.tsx:66` vs `components/ui/segmentado-classes.ts:31`. Fix: in `tabs.tsx:66`, change `data-[state=active]:bg-surface data-[state=active]:text-foreground` to `data-[state=active]:bg-accent-50 data-[state=active]:text-accent-700`. Match the trigger height to `lg:min-h-8`, or build `TabsTrigger` on `opcaoSegmentada`.
- **S3 Empty states are oversized.** `EmptyState` uses `py-16` (64px top and bottom) plus a 48px icon. Its headline and subcopy are both `text-[15px]`, and the subcopy is capped at `max-w-sm` (384px), which turns 2-line sentences into 4 lines with an orphan word ("improvisar.", "aciona."). Empty cards come out 270–390px tall with one sentence inside: Acompanhar ×2, Execuções, Conhecimento, Revisão, Memória, Sugestões, Skills, Roteadores, Chaves. Source: `components/empty/EmptyState.tsx:57`, `:62`, `:64`. Fix: `py-16` → `py-10`, headline `text-[15px]` → `text-[14px]`, subcopy `text-[15px] max-w-sm` → `text-[13px] max-w-md`.

---

## ia (IA hub, desk)

1. **Search field "Procurar em IA"**: it is 48px tall with 15px text, against the 36px rule. Source: `components/shell/MaisDaArea.tsx:143`. Fix: `h-12` → `h-11 lg:h-9`, `md:text-[15px]` → `md:text-[14px]`.
2. **Row icon tiles (Agentes, Conhecimento…)**: they are 64×64 with a 32px glyph, well above the 40px list-avatar limit. Each row ends up about 97px tall. Source: `components/shell/NavHub.tsx:146`. Fix: `md:size-16 md:[&_svg]:size-8` → `md:size-10 md:[&_svg]:size-5`.
3. **Row title and description**: the title is 17px bold and the description 15px (scale: 14px body, 13px secondary). Source: `MaisDaArea.tsx:102` (`md:text-[17px] md:font-bold`) and `:110` (`text-[15px]`). Fix: `md:text-[17px]` → `md:text-[15px] md:font-semibold`, and description `text-[15px]` → `text-[13px]`.
4. **"Avançado" floats alone at the bottom of the right column (x 850, y 838).** It reads as part of "Acompanhar", not as a page-level section. The cause is `lg:columns-2`, which pours the collapsed `<details>` into whichever column is shorter. Source: `MaisDaArea.tsx:152`. Fix: render collapsed sections after the columns at full width (`[column-span:all]` on the `<details>`, or move them out of the columns container).
5. **The section heading "Acompanhar" repeats the first item "Acompanhar" directly below it.** Source: `lib/nautilus/hub-da-ia.ts:51`. Fix: rename the section, e.g. "Acompanhar e decidir".
6. **Item "Propostas"**: the same screen is called "Sugestões da IA" in its own breadcrumb, so one destination has two names. Source: `lib/navigation/catalogo.ts:753` ("Propostas") vs `lib/nautilus/menu-novo.ts:127` ("Sugestões da IA"). Fix: change the catalog label to "Sugestões da IA", or apply `rotulos` in `reagruparHubDaIa`.

## agentes (desk)

1. **Table header strip**: 15px header labels against a 13px rule. Source: `app/app/ai/agents/_components/AgentsList.tsx:145` (`[&_th]:text-[15px]`). Fix: → `[&_th]:text-[13px] [&_th]:font-medium`.
2. **Status filter shows only "Todos"**: the visible label does not say what it filters (situação). Source: `AgentsListFilters.tsx:65`. Fix: "Todas as situações", or the usage pattern "Situação: todas".
3. Two blue primaries ("Criar" in the top bar and "Novo agente") appear on every list screen. This comes from the shell, and the content side is correct. No other defect.

## agente-novo (desk)

1. **Stepper pills are 56px tall with 15px text and a 36px number circle.** They are the biggest thing on the screen and wider than the form. Source: `components/nautilus/IndicadorDePassos.tsx:134` (`lg:min-h-14 text-[15px]`) and `:154` (`size-9 text-[15px]`). Fix: `lg:min-h-14` → `lg:min-h-9`, text `text-[14px]`, circle `size-9` → `size-6 text-[12px]`, `gap-3` → `gap-2`.
2. **The stepper spans about 1130px (260→1390) while the form cards stop at 1028 (`max-w-3xl`).** Their right edges do not line up, and connector lines up to 80px (`xl:w-20`) stretch it out. Source: `IndicadorDePassos.tsx:120` and `app/app/ai/agents/[id]/_components/AgentForm.tsx:910`. Fix: add `max-w-3xl` to the stepper `<ol>` (pass `className`) and use `xl:w-10` for the connectors.
3. **The title "Novo agente" is 26px semibold right under the 28px "IA"**, so two titles compete. Source: `AgentForm.tsx:762` (`text-[26px] font-semibold`). Fix: → `text-[20px] font-bold`. The back link "‹ Agentes" is 15px (`VoltarParaAgentes.tsx:18`); make it `text-[14px]`.

## acompanhar (desk)

1. **Second-level tab "Acompanhar"**: it repeats the active header tab "Acompanhar", so two blue "Acompanhar" pills are stacked 75px apart. Source: `app/app/ai/acompanhar/_fileira.tsx:27`. Fix: rename the sub-tab "Resumo".
2. **KPI numbers are drawn at two sizes.** "0" is 36px, while "US$ 0,00" drops to 28px because `data-comprido` triggers at more than 6 characters. That also breaks the row's baselines: "em 0 conversas" sits at y≈301 and "0% do teto" at y≈297. There is plenty of room at 337px card width. Source: `components/nautilus/CartaoDeNumero.tsx:65`. Fix: threshold `valor.length > 6` → `> 10`, or apply `data-comprido` only `max-lg`.
3. **The budget progress bar is only 176px wide inside a 337px card.** Under Uso the same bar spans the full card. Source: `app/app/ai/acompanhar/page.tsx:115` (`w-44`). Fix: → `w-full`.
4. **Each empty list card is about 315px tall for one sentence** (S3). Card links "Ver os casos" and "Ver cada execução" are 15px. Source: `page.tsx:235`. Fix: `text-[15px]` → `text-[14px]`.
5. **KPI card label** ("Respostas da IA"): 15px semibold. Source: `CartaoDeNumero.tsx:53`. Fix: → `text-[13px] font-medium text-muted-foreground`, so the number leads.

## execucoes (desk)

1. **Hierarchy: four segmented controls are stacked** (IA tabs, Acompanhar/Execuções/Roteamento, Todas/Só as falhas, Sem grupo/Por tipo), with four blue active pills inside 150px. Source: `app/app/ai/runs/_components/ExecucoesDeIa.tsx:236-280`. Fix: move "Agrupar" into a small `select` or icon toggle on the list card header, and put "Todas / Só as falhas" on the same row as the sub-tabs.
2. **The explanatory sentence "Tudo que a IA fez por aqui…" is right-aligned to the far edge (x 889→1416)**, 600px away from what it describes. Source: `ExecucoesDeIa.tsx:217-220` (`md:justify-between`). Fix: put it left-aligned under the sub-tab row (`md:flex-col md:items-start`), or drop it.
3. Read in code, not visible in the demo: run rows and group headers use 15px titles. Source: `ExecucoesDeIa.tsx:138`, `:141`, `:351`. Fix: → `text-[14px]`.

## uso-de-ia (desk)

1. Breadcrumb (S1).
2. **KPI numbers at two sizes**: "US$ 0,00" is 28px and the others are 36px (same cause as acompanhar #2, `CartaoDeNumero.tsx:65`). The KPI labels are 15px semibold (`CartaoDeNumero.tsx:53`).
3. **The empty chart card "Quanto gastou por dia (US$)" reserves 200px for "Sem dados no período" in 15px**, which is a big empty block. Source: `components/ai/UsageChart.tsx:65`. Fix: `h-[200px]` → `h-24` when empty, and text `text-[13px]`.
4. **Budget line "gastos de US$ 50,00"**: 15px. Source: `components/ai/BudgetCard.tsx:238`. Fix: → `text-[13px]`.

## follow-ups (desk)

1. **Each flow row shows four buttons inline (Renomear, Duplicar, Exportar, Excluir)**, with a red-tinted "Excluir" always visible. That is heavy, and it does not match the Agentes row, which has "Editar" plus "…". Source: `app/app/ai/followups/_components/FlowsList.tsx:223-228`. Fix: keep one visible action and move Duplicar, Exportar and Excluir into a "…" menu (`AgentRowMenu` pattern).
2. **The sub-tab "Modelos e fluxos / Fila" uses the white active style** (S2). Source: `app/app/ai/followups/page.tsx:48` plus `components/ui/tabs.tsx:66`.
3. **The "Começar de um modelo" text ends at x 1404 while the cards end at 1416.** The ghost button's padding breaks the right edge. Source: `FlowsList.tsx:152`. Fix: add `-mr-3`, or use `variant="link"` with `px-0`.
4. **The flow name "Lembrar orçamento parado"** is 15px (`FlowsList.tsx:196`). Fix: → `text-[14px]`.

## conhecimento (desk)

1. **A full-width green success panel ("Pronto para preparar material.") is the loudest element on the screen**, louder than the task (add material). It holds a 15px title and two 13px lines. Source: `components/ai/ChaveDeConhecimento.tsx:146-150`. Fix: when the state is fine, render a single 13px muted line with a check icon (`flex items-center gap-2 text-[13px] text-muted-foreground`) and keep the green panel for state changes only. Title `text-[15px]` → `text-[14px]`.
2. **The empty-state paragraph wraps to 4 lines with the orphan "improvisar."** (S3, `max-w-sm`). Source: `app/app/ai/knowledge/sources/_client.tsx:154` plus `EmptyState.tsx:64`.

## revisao-de-conversas (desk)

1. **The content is capped at 768px (card ends at x 1028)** while its sibling tabs Materiais and Memória use the full 1156px. Switching tabs makes the layout jump. Source: `app/app/ai/knowledge/revisao/page.tsx:57` (`max-w-3xl`). Fix: `max-w-3xl` → `mx-auto max-w-7xl`, and keep `max-w-3xl` only on the intro paragraph.
2. Empty card (S3).

## memoria (desk)

1. **Three blue primaries on one screen**: "Novo aprendizado" in the header, "Publicar versão", and the empty-state CTA "Criar o primeiro aprendizado". The last breaks DESIGN.md §6 rule 12, which the Conhecimento screen applies. Source: `app/app/ai/memory/_client.tsx:316` (`primary=`). Fix: `primary` → `secondary`.
2. **"Publicar versão" is disabled with no reason given** while the document is empty (the only hint covers non-admins). Source: `memory/_client.tsx:207-214`. Fix: when `content.length === 0`, show the 12px hint "Escreva o documento para publicar." next to the button.
3. **The "Aprendizados" card has about 80px of blank space between its description and the empty state** (S3).
4. **Textarea text is 15px.** Source: `memory/_client.tsx:201`. Fix: → `text-[14px]`.

## casos (desk)

1. **The three lanes are forced to full viewport height (about 670px of grey) with nothing in them.** Source: `app/app/ai/cases/page.tsx:25` (height calc) plus `app/app/ai/cases/_components/CaseList.tsx:150-160`. Fix: when every column is empty, let the lanes size to content (`md:self-start` plus `min-h-48`).
2. **The empty lanes are drawn two ways**: the first has an icon, a bold title and a sentence, and the other two have one grey sentence. Punctuation also differs: "Nenhum caso esperando o cliente." has a full stop, "Nenhum caso concluído" does not. Source: `CaseList.tsx:182-190` and `:45`. Fix: add the full stop at `:45`, and use the same compact block (icon, 13px line) in all three lanes.

## alertas (desk)

1. **Blue fills compete**: the header "Marcar todos resolvidos" is a primary, and every row's "Abrir compromisso" / "Abrir Radar" is a primary too. That makes five or six blue pills on screen. A bulk dismiss should not be the screen's primary. Source: `app/app/ai/inbox/_components/AgentInboxList.tsx:113-120` (header) and `:272` (`variant={pagamento ? "outline" : "default"}`). Fix: header → `variant="outline"`; row action → `variant="secondary"`, keeping blue only for critical rows if a primary is wanted at all.
2. **The filter row mixes two controls** (S2): "Abertos 4 / Resolvidos" is a white-active `Tabs` about 36px tall, and "Todos / Críticos / Atenção / Informativos" is a blue-active segmented control about 42px tall. Their counters also differ: a pale pill ("4") vs a filled blue disc ("1", "3"). Source: `AgentInboxList.tsx:126-160` and `components/ui/controle-segmentado.tsx:36`. Fix: use `ControleSegmentado` for both, with one counter style (the pale `bg-accent-50 text-accent-700`).
3. **The severity badges are lowercase ("crítico", "atenção")** while every other badge is capitalised ("Rascunho", "Desligado"). Source: `lib/ai/agent-inbox-copy.ts:131-135`. Fix: "Crítico", "Atenção", "Informativo".
4. **The subtitle repeats the title.** "Confirme a presença no compromisso" is both the title and the kind label under it. Source: `AgentInboxList.tsx:257-259`. Fix: hide `kindLabel` when it equals `item.title`, leaving "há 58 minutos".
5. **The badge column does not line up**: the badges sit at x 1029, 1019 and 1066 because the button widths differ. Fix: give the action group a fixed width (`md:w-[19rem] md:justify-end`), or put the badge before the title.
6. **Alert title is 15px.** Source: `AgentInboxList.tsx:257`. Fix: → `text-[14px]`.
7. **"Informativos" is greyed out with no reason**: it is disabled because there are 0 items. Fix: show a "0" counter instead of disabling, or hide the option.

## aviso-no-whatsapp (desk)

1. **The whole content block starts at x 262 instead of 260, and the right card ends at 1414 instead of 1416.** The cause is `max-w-6xl` (1152px) centred inside 1156px. Source: `app/app/ai/cases/avisos/page.tsx:50`. Fix: `max-w-6xl` → `max-w-7xl`, like every sibling screen.
2. **"Salvar" sits disabled in the header, far from the form, with no reason given.** It is disabled until a connected number is chosen, which is impossible here. Source: `app/app/ai/cases/avisos/_components/AvisoNoWhatsApp.tsx:285-289`. Fix: when disabled, add a 12px hint under the form ("Escolha um número conectado para salvar"), or move the button to the form footer.
3. **Field labels are 15px semibold** ("Número que envia os avisos"), while Agente-novo labels are 14px medium. Source: `AvisoNoWhatsApp.tsx:72` (`ROTULO_DO_CAMPO`). Fix: → `text-[14px] font-medium`.
4. **The intro sentence is 15px and sits about 2px under the breadcrumb.** Source: `avisos/page.tsx:54`. Fix: → `text-[14px]`, plus S1.
5. **The right panel "Últimos avisos enviados" stacks 12px, 14px, 12px and 11px text.** The 11px lines go below the scale's 12px floor. Source: `EntregasDoAviso.tsx:168` and `:195` (`text-[11px]`). Fix: → `text-xs`.
6. **The toggles sit in grey boxes inside the white card** (a box in a box). Source: `AvisoNoWhatsApp.tsx:347` and `:379`. Fix: drop `rounded-xl bg-surface-elevated p-3` and separate them with `border-t pt-4`.

## sugestoes-da-ia (desk)

1. Breadcrumb about 4px above the segmented control (S1). The segmented control uses the white active style (S2, `ProposalsList.tsx` via `Tabs`).
2. **The screen name differs from the hub entry "Propostas"** (see ia #6). The `sr-only` heading also says "Propostas" (`app/app/ai/proposals/page.tsx:32`).

## skills (desk)

1. **Catalog cards show raw slugs as names** ("objecao-preco", "agendamento"). Source: `app/app/ai/skills/_client.tsx:317` (`{skill.name}`) and `:172` for installed skills. Fix: show a title (frontmatter `title`), or humanise: `name.replace(/-/g, " ")` with the first letter in capitals ("Objeção de preço" needs the real title).
2. **Each catalog card has a full-width blue "Instalar"**, while the header action "Enviar skill" is an outline button. The in-card blues out-shout the page action. Source: `skills/_client.tsx:323-326`. Fix: add `variant="secondary"` (keep `w-full`).
3. **The catalog grid is `xl:grid-cols-4` with two items**, so half the card is empty and the two cards are cramped at 270px, with descriptions wrapping to 7–8 lines. Source: `skills/_client.tsx:305`. Fix: `xl:grid-cols-4` → `lg:grid-cols-3`.
4. **The catalog items are bordered cards inside the "Catálogo" card** (a box in a box). Source: `skills/_client.tsx:311`. Fix: drop `border border-border` and use `bg-surface-elevated/60`, or a divided list.
5. **"Skills instaladas" is an empty card about 390px tall** (S3). Leftover English: "Skills", "Enviar skill", "Playbook". (opinion: "Habilidades")

## roteadores (desk)

Only S1 (breadcrumb 6px above the card) and S3 (four-line paragraph with an orphan word). No other defect.

## chaves-de-ia (desk)

1. **The words disagree**: the header button says "Adicionar credencial", while the tab, empty title and body say "chave". Source: `app/app/ai/providers/_components/PainelDeProvedores.tsx:229` and `app/app/ai/credentials/_moldura.tsx`. Fix: "Adicionar chave".
2. S1 and S3. No other defect.

## modelos-de-ia (desk)

1. **The "De onde o Jev responde" dropdown is a native `<select>`** with a grey fill and the system chevron. It is drawn differently from the "Provedor" and "Modelo" selects 400px above it. Source: `app/app/ai/providers/_components/CartaoDoJev.tsx:572-574`. Fix: use the shared `Select`/`SelectTrigger` (`h-11 lg:h-9 rounded-md`).
2. **The amber LGPD box is inside the white "Decisões rápidas" card**, directly below the amber page banner, so two amber blocks stack within 150px. Source: `CartaoDoJev.tsx:480`. Fix: render it as a 13px line with a warning icon (`flex gap-2 text-[13px] text-warning-fg`), with no fill.
3. **"Colar a chave" is a 32px blue primary next to an outline "Pegar a chave na TypeSafe"**. That is the third blue fill on the screen, and both buttons are smaller than the 36px default. Source: `CartaoDoJev.tsx:645-654` (`size="sm"`). Fix: drop `size="sm"` on both.
4. **The 12px helper "3 pontos precisam de um modelo especialista…" runs about 1110px on one line**, too long to read at that size. Source: `PainelDeProvedores.tsx` (Modelo padrão card, around lines 460-490). Fix: `max-w-2xl`.
5. (opinion) "Jev" is shown without explanation in the label "De onde o Jev responde".

---

## Top 10 for this group (what most improves breathing room)

1. **Shrink the EmptyState** (`components/empty/EmptyState.tsx:57/62/64`): `py-16` → `py-10`, 15px → 14/13px, `max-w-sm` → `max-w-md`. It touches 10 of the 18 screens.
2. **Fix the breadcrumb** (`components/nautilus/CabecalhoDaTela.tsx:279`): 15px → 13px, and render it in flow with `mb-4` so it stops touching the content (7 screens).
3. **Shrink the IA hub rows** (`NavHub.tsx:146`, `MaisDaArea.tsx:102/110/143`): 64px icon → 40px, 17/15px text → 15/13px, 48px search → 36px.
4. **Shrink the new-agent stepper** (`IndicadorDePassos.tsx:120/134/154`): 56px pills → 36px, 15px → 14px, 36px circle → 24px, and cap the stepper to the form width (`max-w-3xl`).
5. **Use one segmented-control style everywhere** (`components/ui/tabs.tsx:66`): blue-tint active pill, and the same height and counter (follow-ups, sugestões, alertas).
6. **Remove the competing blues on Alertas** (`AgentInboxList.tsx:113-120`, `:272`): header bulk action → outline, row actions → secondary.
7. **Stop shrinking money values** (`CartaoDeNumero.tsx:65`) so the KPI cards on Acompanhar and Uso share one number size and baseline. Also make the KPI label 13px muted (`:53`).
8. **Collapse the follow-up row actions** (`FlowsList.tsx:223-228`) into "…", matching the Agentes row.
9. **Fix the Execuções controls** (`ExecucoesDeIa.tsx:217-280`): move "Agrupar" off the toolbar and the description to the left. Rename the "Acompanhar" sub-tab to "Resumo" (`acompanhar/_fileira.tsx:27`).
10. **Bring stray widths onto the 7xl grid**: Aviso no WhatsApp `max-w-6xl` → `max-w-7xl` (`avisos/page.tsx:50`) and Revisão `max-w-3xl` → `max-w-7xl` (`knowledge/revisao/page.tsx:57`). Let empty Casos lanes size to content (`cases/page.tsx:25`).

Not done: mobile screenshots (outside this group). `relatorio.json` is missing from `auditoria-3/`. I made no file edits. The vault "Diário de Conteúdo" entry was not written, because the brief forbids editing any file.
