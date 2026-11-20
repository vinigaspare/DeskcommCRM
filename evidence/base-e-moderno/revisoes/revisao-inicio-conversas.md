# Visual review, lote 5: Início and Conversas group (desktop)

Group: inicio, inicio-semana, radar, conversas, conversas-todas, chat-da-equipe, respostas-rapidas, respostas-rapidas-nova, conexoes, conexoes-oficial, conexoes-modelos, nuvemshop, plus the open-conversation print (`escala/conversa-aberta-desk.png`, 1.224 scale, measurements below are divided back to real px).

All 12 desktop prints exist. `auditoria-3/relatorio.json` does not exist, so no overflow, a11y, CLS or JS-error data was available; everything below comes from the prints and the code. Paths are relative to the repository root. Nothing was edited.

---

## Shared shell (seen on every screen in the group)

1. **desk, topbar, bell and avatar buttons.** They are 44x44 while "Criar" and the search beside them are 36. That's a 44px control on desktop, and the row has three different heights.
   Source: `components/shell/AlertsBell.tsx:43` (`h-11 w-11`) and `components/shell/UserMenu.tsx:49` (`h-11 w-11 … lg:h-11 lg:w-11`).
   Fix: `h-11 w-11` → `h-11 w-11 lg:size-9` in both. In UserMenu also drop the `lg:h-11 lg:w-11` override.

2. **desk, two segmented-control styles on the same screen.** The page tabs (Conversas / Chat da equipe / …, Hoje / Radar, Dia / Semana / Mês, the Radar filter) put blue text on a blue-50 pill. The inbox queue (Fila / Minhas / IA / Todas) and Conexão / Modelos da Meta put black text on a white pill. In Conversas and in Conexões oficial both styles sit one above the other.
   Source: `components/ui/segmentado-classes.ts:24` (blue) vs `components/ui/tabs.tsx:66` (`data-[state=active]:bg-surface … text-foreground`).
   Fix: pick one style. Simplest: give `TabsTrigger` the same active classes as `opcaoSegmentada(true)` (`bg-accent-50 font-semibold text-accent-700`).

3. **desk, two filled blue buttons in every Conversas header.** "Criar" in the topbar plus "Nova conversa" / "Novo canal" / "Nova resposta" / "Conectar canal" 200px below. With "Assumir" in the open conversation that makes three solid blues at once.
   Source: the per-tab action passed to `NoCabecalho` (e.g. `components/connections/MolduraDaLoja.tsx` → `MenuDeConectar noCabecalho`, `app/app/templates/_components/TemplatesClient.tsx`).
   Fix: the tab action becomes `variant="secondary"` (grey pill). "Criar" stays the only solid blue in the casing.

---

## inicio (desk)

1. **KPI row, "Vendido no mês".** "R$ 21.300" sits 12px lower than "0 / 18 / 2" (glyph top 454 vs 442) and is 28px against 36px, so the four numbers do not share a baseline. Cause: `items-end` pushes the number down to the bottom of the 64px ring.
   Source: `components/nautilus/CartaoDeNumero.tsx:61` (`mt-2 flex items-end justify-between`).
   Fix: `items-end` → `items-start`, and give the ring `-mt-2` so it does not grow the card.

2. **"Resumo do dia", sparkle tile.** 44x44 on desktop (measured 264–307), above the 40px ceiling, and the body sentence is 15px.
   Source: `components/nautilus/ResumoDoDia.tsx:67` (`sm:size-11`) and `:74` (`text-[15px]`).
   Fix: `sm:size-11` → `sm:size-10`, `text-[15px]` → `text-[15px] lg:text-[14px]`, and the actions' `sm:pl-[60px]` (line 82) → `sm:pl-14`.

3. **Card head links ("Responder", "Abrir agenda", "Abrir funil"), funnel rows and empty notes.** They are 15px, one step above the 14px body.
   Source: `app/app/inicio/page.tsx:504` (links), `:431` (funnel rows), `:520–521` (Aviso), `:569` ("Primeiros passos" h2). Also `components/ui/linha-do-tempo.tsx:74` (agenda rows, 15px).
   Fix: `text-[15px]` → `text-sm` on all five.

4. **List avatars in "Esperando resposta".** The 18px channel seal covers the second initial ("CM" shows as "C" plus half an "M"). The seal is 45% of the 40px avatar.
   Source: `components/nautilus/AvatarDoContato.tsx:62` (`size-[18px] -bottom-0.5 -right-0.5`).
   Fix: `size-[18px]` → `size-4`, `-bottom-0.5 -right-0.5` → `-bottom-1 -right-1`, icon `size={11}` → `size={10}`.

5. **"Primeiros passos" strip.** "Conectar o WhatsApp" and "Ligar a IA" are filled blue-50 pills, the same treatment as the active segmented option two rows up and the "Hoje" tab. Three blue pills in the top 100px compete with the primary.
   Source: `app/app/inicio/page.tsx:599` (`bg-accent-soft … text-accent-700`).
   Fix: use the neutral pill of the summary actions (`bg-neutro-bg text-foreground`, as in `ResumoDoDia.tsx:97`).

## inicio-semana (desk)

1. **Mixed periods on one screen.** With "Semana" active the page still says "Resumo do dia", "Agenda de hoje" and the badge "1 a confirmar hoje" under "Agendados na semana 8", while the agenda card lists 2 items. The reader can't tell which number is the week.
   Source: `app/app/inicio/page.tsx` (`titulo={t("Resumo do dia")}` ~line 200, `"Agenda de hoje"` ~line 377, badge text `"{n} a confirmar hoje"` ~line 258).
   Fix: drive the three labels from `periodo` like `NOVOS_NO_PERIODO` already does ("Resumo da semana", "Agenda da semana" or keep "Agenda de hoje" but rename the KPI badge "1 a confirmar hoje" → "1 a confirmar").

2. **"Novos contatos na semana" label.** It runs into the icon with a 10px gap and will wrap at 1280px.
   Source: `components/nautilus/CartaoDeNumero.tsx:53` (`text-[15px] font-semibold`).
   Fix: `text-[15px]` → `text-sm` (also fixes the scale: KPI label above body size).

## radar (desk)

1. **KPI row, "Valor em risco".** The "em 120 negócios" badge is 4px higher than the other three badges (text 307 vs 311) because the money value drops to 28px. Same cause as Início item 1.
   Source: `components/nautilus/CartaoDeNumero.tsx:61` + `app/interface-nova.css:424` (`[data-comprido]` 28px).
   Fix: as Início 1, plus `min-h-9` on the number line so short and long values take the same height.

2. **"Em voo" card, rows.** Each row ends in "Ver compromisso" (four identical blue links stacked), which squeezes the reason to "Confirme a presença…" / "Compromisso agend…". The link also sits 16px from the right edge while the title sits 20px from the left.
   Source: `app/app/radar/_components/RiskRadarList.tsx:436–463` (`sm:pr-4` on the li, link at 455–461).
   Fix: drop the per-row link (the row already opens the conversation). Put a 16px `CaretRight` in its place, as in "Sem próximo passo", or show the link only on hover/focus (`lg:opacity-0 group-hover/linha:opacity-100`). `sm:pr-4` → `sm:pr-5`.

3. **Text at 15px.** This covers row names, compact rows, "Parados por etapa" rows and empty notes.
   Source: `RiskRadarList.tsx:200, 302, 330, 356, 442, 485` (and 113–114 in the empty radar).
   Fix: `text-[15px]` → `text-sm`.

4. **"Sem próximo passo" list.** A red "Crítico" badge on every row of a list filtered to "Todos" where all rows are critical. Six identical red pills in a column make noise and carry no information.
   Source: `RiskRadarList.tsx:497–499`.
   Fix: render the badge only when `filtro === "todos"` and the visible list mixes risks, or only for `em_risco` rows.

## conversas (desk, Fila tab, no conversation open)

1. **List empty state says the opposite of the data.** The default tab is "Fila 0" while "Todas 18" exists. The list says "Sem conversas por aqui / Quando chegarem mensagens…", which reads as an empty inbox, and it has no way forward.
   Source: `components/inbox/ConversationList.tsx:216–218` (`<EmptyInbox />` with no actions); text in `components/empty/variants.tsx:33–34`.
   Fix: when the tab is `fila` and `countFor.all > 0`, show "Ninguém esperando na fila" with a secondary button "Ver todas (18)" that switches the tab.

2. **Contact column with nothing in it.** It takes 290px of the 1156px work area to show a 12px centred sentence and "Recolher". Its text is 12px, the centre column's empty text is 14/12, and the list's is 15/15: three empty states drawn three ways side by side.
   Source: `components/inbox/CRMSidePanel.tsx:1015–1024` (`text-xs`), `components/inbox/InboxLayout.tsx:1259–1263` (thin icon, `text-sm`/`text-xs`), `components/empty/EmptyState.tsx:57–64` (tile + 15px).
   Fix: with no conversation selected, render the panel collapsed (`recolhido` true) so the thread pane takes the width. Align the centre empty state to `EmptyState` (tile icon, 14px title, 13px subcopy).

3. **List column padding and control stack.** Search, queue and chips sit 12px from the card edge (`px-3`) with 8px between the three rows. That's under the 16px card-padding floor, and three grey bars stack in 125px.
   Source: `components/inbox/InboxFilters.tsx:507` (`space-y-2 px-3 pt-3`).
   Fix: `px-3 pt-3` → `px-4 pt-4`, `space-y-2` → `space-y-3`.

## conversas-todas (desk)

1. **List avatars 48px.** Measured 48 (276–323), above the 40 ceiling. Name and preview are 15px.
   Source: `components/inbox/ConversationListItem.tsx:334` (`h-12 w-12`), `:346` (initials `text-[15px]`), `:383` (name `lg:text-[15px]`), `:418` (preview `lg:text-[15px]`).
   Fix: `h-12 w-12` → `size-12 lg:size-10`, initials `text-[15px]` → `text-sm`, name `lg:text-[15px]` → `lg:text-sm` (keep bold), preview `lg:text-[15px]` → `lg:text-[13px]`.

2. **Assignee chip in each row ("AN Ana", "LU Lucas").** Initials at 8px inside a 16px disc and the name at 10px, below the 12px label floor. Unreadable at scale 1.
   Source: `components/kanban/OwnerBadge.tsx:54, 76, 80, 87` (`compacto` → `text-[8px]`, `text-[10px]`).
   Fix: in `compacto`, drop the disc and render the first name only at `text-xs text-text-muted`, or keep the disc at `h-5 w-5 text-[10px]` with the name at `text-xs`.

3. **Two status marks on each avatar.** A 12px teal dot bottom-left and a 20px channel seal bottom-right, with no legend for the dot.
   Source: `ConversationListItem.tsx:350–359`.
   Fix: (opinion, see end) keep only the channel seal and move "quem está no comando" to the assignee chip in row 3.

## Open conversation (desk, `escala/conversa-aberta-desk.png`, real px)

1. **Contact name cut while the badges keep their room.** The name shows as "Juliana Pra…" at about 110px while "Aberta" and "Demonstração (sem c…" (also cut) take about 200px of the same line.
   Source: `components/inbox/ConversationHeader.tsx:285` (h2 `min-w-0 truncate`), `:313–323` (channel badge `max-w-[12rem] shrink-[6]`).
   Fix: move the channel badge out of the name line into the phone line (line 345: `{phone} · {rotuloCanal}`) and give the h2 `shrink-0 max-w-full`. The name then fits in 453px.

2. **Header eats 180px before the first message.** At 1366 the action bar wraps under the identity (avatar + three lines, then search / Assumir / Mais ações), then the deal strip adds 40px. The thread starts 180px below the card top, on a 900px screen.
   Source: `ConversationHeader.tsx:265` (`flex-wrap … md:py-3`) and the identity block at 277–350.
   Fix: drop the owner line (it repeats the list chip and the side panel's "Dono da carteira") or join owner and phone on one line ("Ana · (10) 98765-4321"). `md:py-3` → `md:py-2.5`. That brings the header to two rows.

3. **Header avatar 44px.**
   Source: `ConversationHeader.tsx:280` (`size-11`).
   Fix: `size-11` → `size-10`.

4. **Deal strip truncates twice.** "Limpeza + clarea…" and "Pacie…" are both cut in the same 453px row, next to a full "R$ 1.250,00" and the stage badge.
   Source: `components/inbox/NegocioDoCabecalho.tsx`.
   Fix: drop the pipeline name ("Pacie…") on this line (the stage badge already says where it is), so the title gets the room.

5. **Side panel, contact action trio.** "Marcar compromisso" is wider than its 86px column and touches the divider. The divider between items 1 and 2 is drawn as a curved line: Tailwind 4 `divide-x` puts `border-inline-end` on item 1, and item 1 has `rounded-md`. The one-line "Ver contato" sits 11px lower than the two-line labels, so the three icons do not line up.
   Source: `components/inbox/CRMSidePanel.tsx:1094–1124` (line 1097 `rounded-md`, grid at 1094).
   Fix: remove `rounded-md` from line 1097. `justify-center` → `justify-start` on the three items so icons share a top line. Shorten the label to "Agendar" (fits 86px at 13px).

6. **Side panel contact avatar 56px, name 18px, phone 15px.**
   Source: `CRMSidePanel.tsx:1054` (`h-14 w-14`), `:1058` (initials `text-lg`), `:1064` (`text-lg font-bold`), `:1076` (`text-[15px]`).
   Fix: `h-14 w-14` → `size-10`, initials `text-lg` → `text-sm`, name `text-lg` → `text-[15px]`, phone `text-[15px]` → `text-[13px]`.

7. **Side panel section headings drawn two ways.** "Copiloto" is 17px bold with a 32px blue tile. "Contato", directly below, is a 12px semibold label. Same level, two weights.
   Source: `components/nautilus/Copiloto.tsx:55–57` vs `CRMSidePanel.tsx:1045`.
   Fix: give "Copiloto" the same 12–13px semibold label as "Contato" and keep the sparkle as a 16px inline icon, or raise "Contato" to the same 15px bold. One rule for every module header in the panel.

8. **Read ticks invisible on the blue bubble.** "Lida" uses `text-info` (blue) on the `bg-accent` bubble; in the print the ticks after "14:08" are barely visible.
   Source: `components/inbox/MessageBubble.tsx:102`.
   Fix: on outbound bubbles use `text-primary-foreground` for "Lida" too, and distinguish read by the double tick shape, or use `text-sky-200`.

9. **Bubble meta text below the floor.** The time is 10px and the "Atendente" sender label 11px.
   Source: `MessageBubble.tsx:545` (`text-[10px]`), `:459` and `:464` (`text-[11px]`).
   Fix: both → `text-xs`.

10. **Composer mode switch looks like two loose buttons.** "Responder" is a grey pill and "Nota interna" plain text, with no track, while "Sugerir resposta" on the same line is a blue-50 pill that reads like the selected option.
    Source: `components/inbox/Composer.tsx:1084–1110`.
    Fix: wrap the two in `trilhoSegmentado` and use `opcaoSegmentada(mode === …)` (or the note's warning tint for "Nota interna"). Give "Sugerir resposta" `variant="ghost"` with the sparkle, so the blue is not a second "selected" look.

11. **Composer field 44px tall.** Measured about 44 real. The bar is `p-1` plus a 36px textarea plus border.
    Source: `Composer.tsx:1148` (`rounded-[22px] … p-1`).
    Fix: `p-1` → `p-0.5`, or textarea `lg:min-h-9` → `lg:min-h-8`, to land at 36–38.

12. **Date separator "16/11/2026".** It's a raw numeric date, while the rest of the app writes "Quinta-feira, 19 de novembro".
    Source: `components/inbox/ChatThread.tsx:85` (`format(d, "dd/MM/yyyy")`).
    Fix: `"EEEE, d 'de' MMMM"` for the current year and `"d 'de' MMMM 'de' yyyy"` otherwise; "Hoje" / "Ontem" for the last two days.

## chat-da-equipe (desk)

1. **DM avatars 44px with 11px initials and 6px between rows.** Measured 44 (296–339, 346–389). The initial is a small letter floating in a large disc, and the rows nearly touch.
   Source: `app/app/equipe/_lista.tsx:215` (`h-11 w-11`), `:36` (`md:min-h-12`), `components/equipe/FotoDaPessoa.tsx:22` (`text-[11px]`).
   Fix: `h-11 w-11` → `size-9`, and give the row `md:min-h-11 md:py-1`. In FotoDaPessoa scale the initial with the disc (`text-[13px]` at size-9).

2. **Channel title 20px.** "# geral" in the thread header is `md:text-xl` (20), above the 18 ceiling. Same in the DM header.
   Source: `app/app/equipe/_client.tsx:407` and `:583` (`md:text-xl`).
   Fix: `md:text-xl` → `md:text-lg`.

3. **Empty thread.** A single bold sentence is pinned 140px from the top, with 430px of blank below. Body text is 15px.
   Source: `app/app/equipe/_client.tsx:525–531` (`EmptyState` with headline only), `components/empty/EmptyState.tsx:57` (`py-16`, not centred).
   Fix: wrap it in `flex flex-1 items-center justify-center`. Headline "Nada por aqui ainda", subcopy "Escreva a primeira mensagem do canal." In EmptyState, `text-[15px]` → `text-sm` (lines 62, 64).

4. **Message field 50px tall.** Measured 809–859.
   Source: `app/app/equipe/_campo.tsx:226` (`min-h-11 … lg:min-h-9`) inside a padded wrapper.
   Fix: match the inbox composer after its fix (36–38).

5. **Group titles "Canais" / "Mensagens diretas" at 18px bold.** Section labels inside a 288px list at card-title size; together with the 20px thread title, three 18–20px bold lines compete.
   Source: `app/app/equipe/_lista.tsx:34` (`md:text-lg md:font-bold`).
   Fix: `md:text-lg md:font-bold` → `md:text-[13px] md:font-semibold md:text-muted-foreground`.

## respostas-rapidas (desk, empty)

1. **"+ Novo grupo" alone on a row.** A ghost button occupies its own 36px row between the header and the card. Its right edge is 14px inside the "Nova resposta" edge (1402 vs 1416), so the two right-hand actions do not align.
   Source: `app/app/templates/_components/TemplatesClient.tsx:420–431`.
   Fix: hide it while there are no answers (`canShare && !semRespostas`). When shown, add `-mr-3` (ghost padding) so the text aligns with the header button edge.

2. **Headline ends with a period ("Nenhuma resposta rápida ainda.").** Other empty headlines in the group have none ("Sem conversas por aqui", "Selecione uma conversa").
   Source: `TemplatesClient.tsx:447`.
   Fix: drop the period.

## respostas-rapidas-nova (desk)

1. **Leftover English on the audio field.** The native `<input type="file">` shows "Choose File  No file chosen" at the bottom of the fold. It is also drawn differently from the dashed "Adicionar imagem" tile right above it.
   Source: `app/app/templates/_components/CamposDaResposta.tsx:209–214`.
   Fix: do what the image picker does (lines 173–191): `className="peer sr-only"` on the input, plus a `Label` styled as a button "Escolher áudio" and the file name next to it.

2. **"Arquivo de áudio" has no "(opcional)"** while "Imagens (opcional)" and "Atalho (opcional)" do, and the hint says all three are optional.
   Source: `CamposDaResposta.tsx:208`.
   Fix: "Áudio (opcional)".

3. **Three stacked help lines under the variable chips.** "Texto, imagem e áudio são opcionais", "Use {{primeiro_nome}} e {{nome}}…" and "Para não depender do dado…" form a 70px block of 13px grey text. The second line repeats what the two chips above already do.
   Source: `CamposDaResposta.tsx:133–141`.
   Fix: delete the "Use {{primeiro_nome}} e {{nome}}" paragraph, and move "Texto, imagem e áudio são opcionais" up under the page description.

## conexoes (desk)

1. **Group title repeats the only item.** "WhatsApp por QR" is the group heading and the item below it. The same goes for "Redes sociais" / "Redes sociais".
   Source: `components/connections/canais-da-lista.ts:211` and `:223–230`.
   Fix: rename the groups to "WhatsApp" (QR and oficial together: "Por QR", "API Oficial (Meta)", "Provedor parceiro") and "Redes sociais" items to "Facebook e Messenger" (or whatever the intermediary covers). Alternatively drop the heading when the group has one item.

2. **List text above scale.** Group headings are 16px and items 15px.
   Source: `components/connections/ListaDeCanais.tsx:113` (`lg:text-base`), `:193` (`text-[15px] … lg:text-[15px]`).
   Fix: headings `lg:text-base` → `lg:text-[13px]`, items `lg:text-[15px]` → `lg:text-sm`.

3. **"Conectar canal" twice on the same screen.** It appears as the primary in the header and as an outlined button at the foot of the list. The disabled "Conectar novo WhatsApp" in the detail makes three connect buttons.
   Source: `components/connections/MolduraDaLoja.tsx` / Conexões page (`rodape={<MenuDeConectar …/>}` and `MenuDeConectar noCabecalho`), `components/connections/ConnectionsClient.tsx:469`.
   Fix: keep the header one. Remove the list footer button on desktop (`lg:hidden` on the `rodape` wrapper, `ListaDeCanais.tsx:147`).

4. **Grey status dots with no meaning given.** Every row ends in the same 10px grey dot; nothing on screen says grey = not connected.
   Source: `ListaDeCanais.tsx:227–229` (`max-lg:hidden` dot, label only in `sr-only`).
   Fix: show the dot only for states other than `desligado`. Without a connection, no mark at all.

## conexoes-oficial (desk)

1. **Primary button stretched to 796px.** "Validar e conectar" fills the whole card width because it is a child of `flex-col`. No other form in the group has a full-width button on desktop.
   Source: `components/connections/CanalOficialClient.tsx:298`.
   Fix: add `className="self-start"` (or `sm:self-end`).

2. **Two 18px bold titles 30px apart.** "API Oficial (Meta)" and "Conectar canal oficial" are the same size and weight. The detail header also declares `lg:text-[24px]`, which `html:root .ds-titulo-de-cartao` overrides, so it renders at 18; the class is dead.
   Source: `components/connections/PecasDoDetalhe.tsx:102` and `CanalOficialClient.tsx:252`.
   Fix: in PecasDoDetalhe use `ds-titulo-de-cartao` alone (remove `lg:text-[24px]`). Render the form heading as a 15px semibold subhead (`text-[15px] font-semibold`).

3. **Channel icon 44px with the title top-aligned to it.** The title line sits on the icon's top half (title centre about 226, icon centre 238), so they look misaligned when there is no subtitle.
   Source: `PecasDoDetalhe.tsx:98–99` (`items-start`, `size={44}`).
   Fix: `size={44}` → `size={36}` and `items-start` → `items-center` (keep `items-start` only when `subtitulo` is present).

4. **Text-field width.** 16-digit IDs sit in 796px fields.
   Source: `CanalOficialClient.tsx:261–293`.
   Fix: (opinion) `max-w-md` on the form's field wrappers.

## conexoes-modelos (desk)

1. **Empty state sends the user to where they already are, with no button.** "Conecte o canal oficial em Conexões, na linha API Oficial (Meta)…": the user is on that exact line, and the "Conexão" tab is one click away but not offered. Below it is 450px of empty card.
   Source: `components/connections/TemplatesClient.tsx:265–267`.
   Fix: text → "Os modelos vêm da sua conta do WhatsApp Business. Conecte o canal oficial para sincronizar." plus a secondary button "Conectar agora" that sets the sub-tab to `conexao` (same `irPara` used in `ConexoesShell.tsx:144`).

## nuvemshop (desk)

1. **The channel list changes between screens.** On Conexões the list has no "E-commerce" group. On the Nuvemshop page the same list gains "E-commerce › Nuvemshop", so items shift down 85px and "Outros canais" moves.
   Source: `app/app/connections/page.tsx:33` (`loja` is `null` when not configured) vs `components/connections/MolduraDaLoja.tsx:47` (always `loja={{ estado }}`).
   Fix: pass the same value in both. Either always show the group (`loja: { estado: "desligado" }` when not configured), or hide it on the Nuvemshop page too.

2. **Same "not set up in this installation" state drawn two ways.** For WhatsApp por QR it's a yellow warning box. For Nuvemshop it's an 18px heading plus 15px grey text, and the detail header has no "Não conectado" badge while API Oficial has one.
   Source: `app/app/integrations/nuvemshop/page.tsx:60–74` (`selos={!configured ? null …}`) and `:92–94`.
   Fix: `!configured` → `<Badge variant="neutral">{t("Não configurado")}</Badge>`, and render the explanation with the same warning box the QR screen uses (`ConnectionsClient`). Body `text-[15px]` → `text-sm`.

3. **Title top-aligned with a 44px icon.** It is more visible here because there is no badge.
   Source and fix: as conexoes-oficial 3.

---

## Opinion (debatable)

- **Início header.** "Hoje | Radar" and "Dia | Semana | Mês" are two segmented controls on one line, and "Hoje" and "Dia" mean the same thing. Folding Radar into a link ("Radar ›") next to "Painel do gestor" leaves one control. Source: `app/app/inicio/page.tsx` header (around `PeriodoDoInicio`, line 535).
- **Início.** "Esperando resposta" appears twice, as a KPI and as the list card title. The list card could be "Quem espera".
- **Conversas header.** The page title "Conversas" and its first tab "Conversas" repeat. The first tab could be "Caixa de entrada".
- **Conversation list rows.** The teal "who's in charge" dot could go: the row's third line already names the assignee.
- **Conexões oficial.** The ID placeholders ("1103328999528818") look like filled values; "Ex.: 1103…" or an empty field with the hint below would read better.
- **Conexões info strip.** It uses `bg-info-bg` (grey-blue #D5E1EA), a third blue next to accent-50 and accent-soft. It could be neutral grey.
- **KPI labels.** These are 15px semibold (`CartaoDeNumero.tsx:53`); 14px would match the body (counted as Início-semana 2 above because it causes the icon collision).

---

## Top 10 fixes for breathing room, this group

1. **Conversation list avatars 48 → 40, names and previews 15 → 14/13** (`ConversationListItem.tsx:334, 346, 383, 418`). Lighter on every row of the busiest screen.
2. **Open-conversation header from 3 rows + strip to 2 rows.** Move the channel badge to the phone line and drop the owner line (`ConversationHeader.tsx:285, 313–350`). Frees about 40px for messages and ends "Juliana Pra…".
3. **Side panel contact card: avatar 56 → 40, name 18 → 15, phone 15 → 13, fix the curved divider and the action alignment** (`CRMSidePanel.tsx:1054–1124`).
4. **Collapse the empty contact column when no conversation is open** (`CRMSidePanel.tsx:1015`), and give the Fila empty state a "Ver todas (18)" button (`ConversationList.tsx:216`).
5. **Topbar bell and avatar 44 → 36** (`AlertsBell.tsx:43`, `UserMenu.tsx:49`). Fixes the casing on every screen.
6. **One segmented-control style** (`components/ui/tabs.tsx:66` → the `opcaoSegmentada` active look), and the composer mode switch onto the same control (`Composer.tsx:1084`).
7. **KPI number baseline: `items-end` → `items-start`** (`CartaoDeNumero.tsx:61`). Aligns the four numbers and the badges on Início and Radar.
8. **Radar "Em voo": remove the four repeated "Ver compromisso" links** (`RiskRadarList.tsx:455–461`). The reasons stop being cut.
9. **Team chat: DM avatars 44 → 36 with row air, thread title 20 → 18, empty state centred** (`equipe/_lista.tsx:215, 34`, `equipe/_client.tsx:407, 525`).
10. **Sweep the remaining 15px body text to 14** in `app/app/inicio/page.tsx` (431, 504, 520, 521, 569), `RiskRadarList.tsx`, `ListaDeCanais.tsx:113, 193`, `ResumoDoDia.tsx:74`, `EmptyState.tsx:62–64`, `linha-do-tempo.tsx:74`. Also raise the 8–11px bubble and assignee text to 12 (`MessageBubble.tsx:459, 464, 545`, `OwnerBadge.tsx` compacto).

Not a breathing fix but must ship: the English "Choose File / No file chosen" on Nova resposta rápida (`CamposDaResposta.tsx:209`).
