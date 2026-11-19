# Visual review, lote 5: Agenda, Divulgar and Resultados (desktop)

Scope: 18 screens from `auditoria-3/desk-claro/`, 1440x900 at scale 1. All 18 files exist; none was skipped and none shows "página não encontrada".

How it was measured: each screenshot was read, and the same 18 routes were opened again at 1440x900 in the local app (localhost:3000, Marina at Clínica Sorriso) with `getComputedStyle` and `getBoundingClientRect`, read only. The px values below come from that pass, not from eyeballing. `relatorio.json` is not in `auditoria-3/`, so overflow, CLS and JS errors were not cross-checked. No screen has horizontal overflow at 1440.

Source paths are relative to the repository root `/Users/viniciusgasparetto/Sites/crm-whatsapp-saas/.claude/worktrees/base-e-etapa-1-d81d94`.

---

## A. Shared pieces (fix once, many screens improve)

**A1. Number card label still at 15px.** Screens: painel, resultado-por-campanha, atividades, faturamento, evolucao-da-ia (desk).
- Element: the label above every big number ("Agendas marcadas", "Negócios novos", "Entrou", "A equipe", "Regras que você ensinou").
- Problem: 15px/600, the scale says 14px for body (or 13px for secondary). It is the most repeated text in the Resultados area.
- Source: `components/nautilus/CartaoDeNumero.tsx:53`.
- Fix: `text-[15px]` → `text-sm` (14px), keeping `font-semibold`.

**A2. Empty state at 15px with 64px of vertical padding.** Screens: avisos-de-agendamento ("Nenhum aviso ainda"), automacoes ("Crie sua primeira automação"), anuncios-meta ("Nenhuma conta de anúncios conectada.").
- Problem: headline 15px/600 and description 15px; `py-16` gives a 312px card for three lines of text.
- Source: `components/empty/EmptyState.tsx:57,62,64`.
- Fix: headline `text-[15px]` → `text-sm`; description `text-[15px]` → `text-[13px]`; `py-16` → `py-10`.

**A3. Breadcrumb at 15px, touching what comes below.** Screens: atividades, historico, agencia.
- Element: "Mais › Atividades" / "Avançado › Agência" under the page title.
- Problem: 15px text; it is `absolute top-full`, so it lands in the header gap and its bottom (y=143) touches the trilho or card below (y=144): 1px between unrelated groups.
- Source: `components/nautilus/CabecalhoDaTela.tsx:280`.
- Fix: `text-[15px]` → `text-[13px]`, and render it in flow (drop `absolute top-full`) or give pages that have a trail `pt-10` so 16px stay between trail and content.

**A4. Breadcrumb names the wrong screen on Histórico.** Screen: historico.
- Problem: the trail says "Mais › Atividades" while the open screen is Histórico (the trilho below shows "Histórico" selected).
- Source: `components/nautilus/MenuNovo.tsx:403-404` (`tela: t(noMais.label)` resolves to the parent from `dentro` in `lib/nautilus/menu-novo.ts:170`).
- Fix: use the label of the destination that matches the pathname, or hide the trail when the page already shows its own fileira.

**A5. Two solid blue buttons in the top right.** Screens: agenda ("Criar" + "Marcar horário"), campanhas ("Criar" + "Nova campanha"), automacoes ("Criar" + "Nova automação"), faturamento ("Criar" + "Lançamento").
- Problem: the topbar "Criar" and the page primary are both filled blue, 40px apart vertically; two things compete as the main action.
- Source: `components/nautilus/BotaoCriar.tsx:64` (`ds-pilula-ativa`).
- Fix: on desktop give "Criar" the secondary look (`ds-botao-secundario`, blue icon only) and leave the filled blue to the page action.

**A6. Topbar bell and avatar at 44px on desktop.** All 18 screens.
- Problem: 44x44 (bell) and 44x44 button with 40px avatar; the search beside them is 34px. Above the 36px desktop control.
- Source: `components/shell/AlertsBell.tsx:43` (`h-11 w-11`), `components/shell/UserMenu.tsx:49-50`.
- Fix: add `lg:h-9 lg:w-9` to both; avatar `h-10 w-10` → `lg:h-8 lg:w-8`.

**A7. Section titles shifted 4px right by `px-1`.** Screens: painel ("Equipe · Hoje", x=264 against cards at 260), resultado-por-campanha ("Campanha · Último toque" and the footnote, x=264), agencia (paragraph at x=264).
- Problem: left edges do not line up with the cards; other section titles (Automações "Comece de um modelo", Mais "Dinheiro") sit at 260.
- Source: `app/app/painel/page.tsx:381`, `app/app/ads/campanhas/page.tsx:212,335`, `app/app/agencia/page.tsx:65`.
- Fix: remove `px-1`.

**A8. A whole row for the date range.** Screens: faturamento, evolucao-da-ia.
- Problem: the "De / Até" pills sit alone, right aligned, in a 36px row (y=144) with 780px of empty space to their left; the content starts 52px lower than on sibling screens. The date text inside is 15px.
- Source: `app/app/faturamento/_client.tsx:328`, `app/app/ai/evolution/_client.tsx:357` (`md:text-[15px]`), row at `evolution/_client.tsx:413`.
- Fix: move the pair to the header slot (`<NoCabecalho>`, next to "+ Lançamento" / at the right of the tabs) and `md:text-[15px]` → `md:text-sm`.

---

## B. Agenda

### agenda (desk)
1. **Grid blocks: patient name cut.** Every block reads "09:00 Marco…", "10:00 Carla …", "11:00 Ferna…": time and name share one 87px line at 12px, while the second line holds only the type. Source: `components/agenda/GradeDaAgenda.tsx:523-530`. Fix: first line = name only (`agendamento.quemSeraAtendido`), second line = `09:00 · Avaliação`; "Marcos Vieira" at 12px/600 is about 80px and fits.
2. **Number cards: padding 12px and mismatched labels.** The three cards use `py-3` (12px top and bottom). "A confirmar" is an amber badge while "Hoje" and "Faltas na semana" are plain 14px text, so the "1" sits 6px lower (y=250) than "2" and "0" (y=244). Source: `components/agenda/NumerosDaAgenda.tsx:59,70-73,77`. Fix: `px-3 py-2.5 sm:px-4 sm:py-3` → `p-4`; replace the Badge with the same `<p className="text-sm font-semibold">` plus a small amber dot, or give all three label rows `h-6`.
3. **Too many solid blue fills in one view.** Sidebar "Agenda", "Criar", "Marcar horário", the "qui 19" day pill and the "2" counter on "Próximos" are all filled blue. Source: day pill `components/agenda/GradeDaAgenda.tsx:688`; counter `components/agenda/HistoricoDaAgenda.tsx:192`. Fix: day pill `bg-accent text-accent-foreground` → `bg-accent-soft text-accent-700`; counter on the active tab `bg-accent` → `bg-surface text-accent-700`. (Plus A5.)
4. **Text below the 12px floor.** Hour labels "07:00…" (11px) and the counters in "Horários marcados" (11px); the type line in blocks is 11px. Source: `GradeDaAgenda.tsx:528,567`, `HistoricoDaAgenda.tsx:192`. Fix: `text-[11px]` → `text-xs`.

### avisos-de-agendamento (desk)
1. **Body text at 15px.** Intro "Receba no WhatsApp cada horário…" and the two switch labels ("Usar o mesmo número…", "Receber avisos de agendamento…") are 15px. Source: `app/app/agenda/avisos/_components/AvisoDeAgendamento.tsx:119,204,277` (also `:102` and `:384`). Fix: `text-[15px]` → `text-sm`.
2. **Note about the test floats away from its button.** "O teste manda uma mensagem…" starts 36px below "Enviar teste", because an empty 20px status line sits between them. Source: `AvisoDeAgendamento.tsx:323-345`. Fix: put the note right under the button and render the status line after it (or only when there is a status); `gap-2` stays.
3. **"Salvar" disabled with no reason.** The header button is at half opacity with no hint. Source: same file, header action. Fix: `title`/tooltip "Nada para salvar" or show the button only after a change.
4. Empty "Últimos avisos": see A2.

---

## C. Divulgar

### campanhas (desk)
1. **Campaign title too big for a card.** "Avaliação de clareamento" in the open campaign is 24px/700 inside a card; card titles are 18px. Source: `app/app/campaigns/[id]/_client.tsx:159`. Fix: `lg:text-[24px]` → `lg:text-[20px]` (the rule of thumb maps 24 to 20).
2. **15px everywhere in the list and the card.** List names (15/600), filter "Todas as situações", subtitle "WhatsApp · terminou…", metric labels "Na lista…Responderam", "Progresso", message bubble and the "Todos" filter. Source: `app/app/campaigns/_components/ListaLateralDeCampanhas.tsx:109,160`; `app/app/campaigns/[id]/_client.tsx:160,233,308,338,787`. Fix: `text-[15px]` → `text-sm`.
3. **Left edges of the three right cards differ.** The top card uses `p-6` (content at x=620); "Mensagem" and "Quem está na lista" use `p-5` (x=616). Source: `[id]/_client.tsx:153`. Fix: `p-5 sm:p-6` → `p-5`.
4. **Orphan time on its own line.** In the list, "…terminou 27/10" wraps and leaves "14:34" alone on the next line (rows 1 and 2). Source: `ListaLateralDeCampanhas.tsx:189`. Fix: wrap `quando(...)` in `<span className="whitespace-nowrap">`.
5. **Raw variable in the message.** The bubble shows `{primeiro_nome}` as typed. Source: `[id]/_client.tsx:308-312`. Fix: render variables as a small chip with the readable name ("Primeiro nome").

### campanha-nova (desk)
1. **Step pills too big.** Each step is 56px tall (`lg:min-h-14`) with a 36px number circle and 15px text; the desktop control height is 36px. Source: `components/nautilus/IndicadorDePassos.tsx:134,155`. Fix: `lg:min-h-14` → `lg:min-h-10`, `text-[15px]` → add `lg:text-sm`, circle `size-9` → add `lg:size-7`, `pr-5` → `lg:pr-4`.
2. **Form inset 28px from the page edge.** Title row, steps and card start at x=288 while the page title and every other Divulgar screen start at 260. Source: `app/app/campaigns/new/_client.tsx:263` (`mx-auto max-w-[1100px]`). Fix: drop `mx-auto` (keep `max-w` only if wanted, aligned left).
3. **Intro at 15px.** "Isto cria um rascunho…". Source: `new/_client.tsx:277`. Fix: `text-[15px]` → `text-sm`.
4. **Same choice drawn two ways.** "Enviar pelo número" is a native `<select>` (system arrow); "Conexão que envia os avisos" on Agenda › Avisos is the custom Select for the same kind of choice. Source: `new/_client.tsx:360-363`. Fix: use the same `Select` component.
5. **Warning without a way forward.** "Nenhum número conectado. Conecte um em Conexões…" has no link. Source: `new/_client.tsx:378-380`. Fix: make "Conexões" a link to the connections screen.

### automacoes (desk)
1. **Template cards with 15px bold titles wrapping to three lines.** "Faltou ao horário, chama para remarcar" and "Contato novo do formulário vira tarefa" take 3 lines (62px) in 146px of text width. Source: `app/app/webhooks/_components/RulesTab.tsx:185` (and `:219` for user rules). Fix: `text-[15px] font-bold` → `text-sm font-semibold`.
2. **Inner tabs at 15px.** "Automações / Receber dados / Contatos recebidos / Atividade". Source: `app/app/webhooks/_components/WebhooksClient.tsx:58`. Fix: `text-[15px]` → `text-[15px] lg:text-sm`.
3. Empty "Suas automações": see A2.

### automacao-modelo (desk)
1. **Name cut with room to spare.** "Faltou ao horário, chama para r…" is cut in a 256px field while about 300px are empty between the badges and "Organizar". Source: `app/app/webhooks/automacoes/[id]/_components/CanvasDaAutomacao.tsx:537` (`lg:w-64 lg:flex-none`, `text-[15px]`). Fix: `lg:w-64 lg:flex-none` → `lg:flex-1 lg:max-w-md`; `text-[15px]` → `lg:text-sm`.
2. **Raw variables in the node.** "{{primeiro_nome|"tudo bem"}}" and "{{contact.name}}" (English key) show as code. Source: `CaixaDaAutomacao.tsx:317`. Fix: format variables for display ("Primeiro nome", "Nome do contato") before rendering the summary.
3. **Node titles at 15px and cut.** "Criar tarefa interna (sem mensagem ao…" is clamped in a 224px node. Source: `CaixaDaAutomacao.tsx:314`. Fix: `text-[15px]` → `text-sm`; with 14px it fits two lines.
4. **Palette items 40px tall.** Source: `PaletaDaAutomacao.tsx:53` (`lg:min-h-10`). Fix: `lg:min-h-10` → `lg:min-h-9`.
5. **Trigger said three times.** Node: "Quando" / "Gatilho" / "Quando alguém faltar ao compromisso"; right panel: "Quando" / "Quando alguém faltar…". Source: node title `CaixaDaAutomacao.tsx:274`; panel `PainelDaCaixa.tsx:799`. Fix: node title = the event phrase without "Quando" and drop the "Gatilho" word; in the panel, strip the leading "Quando" from the value.
6. **Toolbar padding 8/12px.** Source: `CanvasDaAutomacao.tsx:524` (`px-3 py-2`). Fix: `px-3` → `px-4` so the back arrow lines up with the palette text below.

---

## D. Resultados

### resultados / Desempenho (desk)
1. **Empty hole under "Meta do mês".** The meta card is 217px tall next to a 414px chart card, leaving 213px of blank page at x 260–635 before "Atrito". Source: `app/app/metrics/_components/MetricsClient.tsx:179` (`items-start`). Fix: move "Ver tabela" into the chart card header and lower the chart from `h-64` to `h-48` (`SeriePanel.tsx:128`), which cuts the card to about 300px; or let the meta stretch (`items-stretch`) with its content centred.
2. **Decimal point in English.** "0.0%" in "Automação". Source: `lib/metrics/atrito.ts:419` (`toFixed(1)`). Fix: `Intl.NumberFormat(idioma, { style: "percent", maximumFractionDigits: 1 })` → "0,0%".
3. **15px rows throughout.** "Empresa", Atrito intro, every metric row ("Turnos até o desfecho…") and its value, funnel rows, the "Todos os atendentes" filter. Source: `MetricsClient.tsx:105,210,215,217,233`, `AtritoPanel.tsx:35,38,57,171`, `MetaDoMesPanel.tsx:109,145,163`, `CsatPanel.tsx`, `PerdasPanel.tsx`, `PrevisaoPanel.tsx`. Fix: `text-[15px]` → `text-sm`.
4. **X axis ticks at uneven steps.** 20/10, 23/10 … 07/11 every 3 days, then 10/11, 12/11, 14/11, 16/11 every 2 days; the last labels crowd. Source: `SeriePanel.tsx:144` (`interval="preserveStartEnd"`). Fix: a fixed step, for example `interval={Math.ceil(baldes.length / 8) - 1}`.

### painel (desk)
1. Number card labels at 15px: see A1.
2. **"Equipe · Hoje" 4px off and 11px from its cards.** See A7; heading-to-cards gap is 11px (533→544). Source: `app/app/painel/page.tsx:381`. Fix: remove `px-1`; add `mb-1` (16px total).
3. **Same warning drawn two ways in one grid.** "Sem registro" shows its warning as amber text; "Esperando resposta agora" shows its warning as an amber badge. Source: `painel/page.tsx:359-366` (`emSelo`). Fix: pick one, the badge, for both.

### anuncios-meta (desk)
Only A2 (empty state at 15px). Otherwise no defect.

### anuncios-google (desk)
1. **Raw environment variable names, broken mid-word.** "GOOGLE_ADS_DEVELOPER_TOKEN, GOOGLE_ADS / _OAUTH_CLIENT_ID…" in monospace; `break-all` splits "GOOGLE_ADS_OAUTH_CLIENT_ID" across two lines. Source: `app/app/ads/google/page.tsx:62` (`break-all font-mono`). Fix: list each name on its own line with `whitespace-nowrap`, inside a `<details>` "Para quem mantém o servidor"; keep the plain sentence visible.
2. **Same "not available" state drawn differently from the Meta tab.** Meta uses the centred empty state with icon; Google uses a plain text card. Source: `google/page.tsx:56-63` vs `app/app/ads/_vazios.tsx:31`. Fix: use `EmptyState` with the plug icon on Google too.

### resultado-por-campanha (desk)
1. Number card labels at 15px: see A1.
2. **Amber notice with no way forward.** "A leitura de anúncios da Meta e do Google não está conectada…" has no link. Source: `app/app/ads/campanhas/page.tsx:201`. Fix: add "Conectar" linking to `/app/ads/meta`.
3. Heading and footnote 4px off: see A7.
4. **Box inside the card.** The table card has `p-2`, so the grey "Total" row floats 8px inside the card edge. Source: `app/app/ads/campanhas/page.tsx:285` (`hidden p-2 xl:block`). Fix: `p-2` → `p-0` with `px-5` on the cells, so the Total row runs edge to edge.

### atividades (desk)
1. **Four rows of navigation before any content.** Main tabs, breadcrumb "Mais › Atividades", trilho "Atividades / Histórico" and a second trilho "Atividades / Por etiqueta"; "Atividades" appears four times between y=72 and y=236. The two trilhos are also drawn differently (14px and 32px tall vs 15px and 31px). Source: `app/app/activities/_fileira.tsx`, `app/app/activities/_components/Relatorios.tsx:25,32-40`, plus A3. Fix: one trilho "Atividades · Por etiqueta · Histórico" and no breadcrumb on this screen; if the second trilho stays, `text-[15px]` → `text-sm` at `Relatorios.tsx:25`.
2. **Number cards half empty.** Cards are forced to 150px (`sm:min-h-[150px]`); content ends about 65px before the bottom. Source: `app/app/activities/_components/ActivityReportClient.tsx:34`. Fix: drop `ALTURA_DO_CARTAO`.
3. **"Por dia" bars: heavy and unlabelled.** Bars are up to 96px wide solid blue blocks; on desktop the count is only in the `title`, so the chart has no visible numbers; day labels are 10px. Source: `ActivityReportClient.tsx:77,82,86`. Fix: `max-w-24` → `max-w-10`, `bg-accent-500` → `bg-accent-300`; show the count above each bar at `text-xs`; labels `text-[10px]` → `text-xs`.
4. **Label cut with room.** "Sugestão de retomada vence…" truncated at 212px (`w-2/5`) while the bar takes 254px. Also 15px. Source: `ActivityReportClient.tsx:361`. Fix: `w-2/5` → `w-1/2`, `text-[15px]` → `text-sm`.
5. **Same 0% in two colours.** "A equipe 0%" grey, "Os agentes 0%" green. Source: `ActivityReportClient.tsx:331`. Fix: `variant="neutral"` for all three.

### historico (desk)
1. **Raw codes and ids as the main content.** "attendant.presence_started", "ai_agent_versions.created", "ai_agents:c3806817", "system", "d4134665", "last_heartbeat_at: 2026-11-16T18:18:03.468+00:00". Source: `app/app/audit/_client.tsx:136,141,144`. Fix: a client dictionary from action code to phrase ("Agente criado", "Versão do agente salva", "Ficou disponível"), with the code moved to a `title`; drop the "system" line under "Sistema"; format timestamps with the date formatter.
2. **English examples in the filters.** Placeholders "ex: lead.created" and "ex: contact". Source: `audit/_client.tsx:210,222`. Fix: "ex.: negócio criado" / "ex.: contato" (or a select of resource types).
3. **Row names at 15px.** "Pessoa da equipe", "Sistema". Source: `audit/_client.tsx:127`. Fix: `text-[15px]` → `text-sm`.
4. Breadcrumb wrong and touching: see A3 and A4.

### faturamento (desk)
1. **Side card stretched to 1363px.** "Por forma de pagamento" has content until y≈590 and then about 770px of empty white card next to the ledger. Source: `app/app/faturamento/_client.tsx:556` (`lg:items-stretch`). Fix: `lg:items-stretch` → `lg:items-start`.
2. **Four numbers in a 2x2 grid with wide empty cards.** Each card is 572px wide for a 166px value; at 1440 four columns fit (240px inner width each). Source: `_client.tsx:511` (`2xl:grid-cols-4`, `gap-3`). Fix: `2xl:grid-cols-4` → `xl:grid-cols-4`; `gap-3` → `gap-4` like the rest of the page.
3. **Three left edges in the ledger and grey boxes inside the card.** Day separators are grey filled pills at x=272, row text at 284, card title at 280. Source: `app/app/faturamento/_lancamentos.tsx:201`. Fix: separators without fill (`bg-surface-elevated` → none, `px-3` → `px-4`, `text-xs`), rows `px-4` so everything lines up at 280.
4. **Everything bold at 15px.** Every description and value is 15px/600. Source: `_lancamentos.tsx:204,215`. Fix: table `text-[15px]` → `text-sm`; description `font-semibold` → `font-medium`.
5. **Lowercase badge.** "pago" / "pendente", while other badges are capitalised ("Concluída", "Pausada", "Confirmado"). Source: `_lancamentos.tsx:225`. Fix: "Pago" / "Pendente".
6. Date row alone: see A8.

### honorarios (desk)
1. **Notice text at 15px.** Source: `app/app/honorarios/_client.tsx:103`. Fix: `text-[15px]` → `text-sm`. Otherwise no defect.

### evolucao-da-ia (desk)
1. **Column intro touching its first card.** "O que mudou" description ends at y=284 and the first card starts at y=283. Source: `app/app/ai/evolution/_client.tsx:161` (`xl:gap-0` on the subgrid cancels the parent `xl:gap-y-3`). Fix: `xl:gap-0` → `xl:gap-y-3` (or `xl:gap-y-4`).
2. **Cards stretched with large empty bottoms.** Column 1 cards are 325px tall with content ending about 150px earlier, because the inner grids stretch to the tallest column. Source: `_client.tsx:492,523,594`. Fix: add `content-start` to the three inner `grid` divs.
3. **Underlined links.** "Ver habilidades disponíveis" and "Configurar um roteador" are underlined; links elsewhere ("Ver tabela", "Ver detalhes", "Definir a meta de agendas") are not. Source: `_client.tsx:231`. Fix: drop `underline underline-offset-4`, keep `hover:underline`.
4. Number card labels at 15px (A1) and date row alone (A8).

### mais-de-resultados (desk)
1. **Icon tiles 64px in a list.** Each row has a 64x64 coloured tile, making rows 97px tall. Source: `components/shell/NavHub.tsx:146` (`md:size-16`, `md:[&_svg]:size-8`). Fix: `md:size-16` → `md:size-10`, `md:[&_svg]:size-8` → `md:[&_svg]:size-5`.
2. **Item titles 17px/700 and descriptions 15px.** Source: `components/shell/MaisDaArea.tsx:102,110`. Fix: `md:text-[17px] md:font-bold` → `md:text-[15px] md:font-semibold`; description `text-[15px]` → `text-[13px]`.
3. **Search field 48px tall with 16px text.** Source: `components/shell/MaisDaArea.tsx:143` (`h-12`, `text-[16px]`). Fix: add `lg:h-9 lg:text-sm`.

### agencia (desk)
1. **Explanation below the state, 4px off.** "As empresas dos seus clientes num lugar só…" sits under the card at x=264. Source: `app/app/agencia/page.tsx:65`. Fix: move it above the card (or into it) and drop `px-1`.
2. **Card title at 15px.** "Esta empresa não é uma agência." Source: `agencia/page.tsx:52`. Fix: `text-[15px]` → `text-sm`.
3. Breadcrumb touching the card: see A3.

---

## E. Opinion (debatable, kept apart)

- agenda: "Horários marcados" puts its four tabs in a 2x2 block (`HistoricoDaAgenda.tsx:172`). It was a deliberate fix for clipping; a single row "Próximos · A confirmar" plus a "Mais" menu, or a `Select`, would read as one control again. (opinion)
- automacao-modelo: "Mensagem pela IA" is the only solid blue icon in the palette (`visual.ts:66`, `ACCENT_SOLIDO`); with "Criar automação" also solid blue it pulls the eye. Using `ACCENT` (soft) would calm it. (opinion)
- anuncios-meta: "Conecte um token de acesso…" uses "token" for a lay user. (opinion)
- evolucao-da-ia: every card carries 3 to 4 lines of 13px explanation; one line plus a "?" would let the numbers breathe. (opinion)
- Date inputs show "11/01/2026" and "mm/dd/yyyy" because the capture browser ran in en-US; in a pt-BR browser the native input shows dd/mm/aaaa. Not counted as a defect.

---

## Top 10 for this group (most breathing gained per change)

1. A1: number card label 15 → 14px (`CartaoDeNumero.tsx:53`). One line, five screens.
2. Faturamento: aside `lg:items-stretch` → `lg:items-start` and four numbers in one row at `xl` (`faturamento/_client.tsx:556,511`). Removes about 770px of empty card and 113px of height.
3. Evolução: `content-start` on the inner grids and `xl:gap-0` → `xl:gap-y-3` (`evolution/_client.tsx:161,492,523,594`). Kills the half-empty cards and the text touching the card.
4. Atividades: one trilho instead of breadcrumb + two trilhos, and drop the 150px card minimum (`Relatorios.tsx`, `ActivityReportClient.tsx:34`).
5. A3/A4: breadcrumb at 13px, in flow with 16px below, naming the right screen (`CabecalhoDaTela.tsx:280`, `MenuNovo.tsx:403`).
6. Histórico: readable phrases instead of raw codes and ids (`audit/_client.tsx:136-144`).
7. Campaign screens at 14px: list, detail card and step pills (`ListaLateralDeCampanhas.tsx:160`, `[id]/_client.tsx:159-160,787`, `IndicadorDePassos.tsx:134,155`).
8. Mais de Resultados: 64px tiles → 40px, 17px titles → 15px, 48px search → 36px (`NavHub.tsx:146`, `MaisDaArea.tsx:102,110,143`).
9. Desempenho: close the 213px hole under "Meta do mês" and fix "0.0%" (`MetricsClient.tsx:179`, `SeriePanel.tsx`, `atrito.ts:419`).
10. A5: topbar "Criar" as secondary so each screen has one blue primary (`BotaoCriar.tsx:64`), together with the Agenda day pill and counter in soft blue.
