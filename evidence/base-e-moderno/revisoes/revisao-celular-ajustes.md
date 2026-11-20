# Visual review, lote 5: Ajustes group (mobile, 390x844)

19/11/2026. 40 screens: every `cel/ajuste-*.png` plus equipe-da-empresa, convidar, extensoes, dados-externos and lgpd. There is no separate `cel/ajustes.png`; `ajuste-indice` is `/app/settings`.

## How it was measured

- **Screenshots.** I read the `auditoria-3/cel/*.png` captures (viewport only, 2x).
- **My own pass.** I ran two read-only Playwright passes against `localhost:3000`, which serves this worktree. Settings: 390x844, `isMobile`, `hasTouch`, account `marina.sorriso@exemplo.test`, between 12:25 and 12:34. Dev-mode overlays were hidden.
- **What the pass recorded:**
  - every visible text by computed size;
  - every input/select/textarea under 16px;
  - every interactive element under 44px, with the switch `::before` and `ds-alvo-44` hit areas counted;
  - horizontal overflow;
  - ellipsis cuts;
  - scroll rails;
  - the end-of-scroll gap to the bottom bar.
- **Images.** I also took a screenshot with the viewport stretched to the content height, which shows the whole page.
- **Files:**
  - scripts: `scratchpad/medir-cel-ajustes.mjs` and `medir-cel-ajustes-2.mjs`;
  - data: `scratchpad/med-cel-ajustes.json` and `med-cel-ajustes-2.json`;
  - images: `scratchpad/cel-ajustes/*-alto.png` and `*-fim.png`;
  - contact sheets: `scratchpad/cel-folhas/`.
- `relatorio.json` reports no problem for any screen in this group. It misses Recursos (see below) because the overflow sits inside `<main>`.

**The worktree was being edited while I worked** (files touched at 12:34–12:45). I re-checked every finding against the code at about 12:50. Some things I measured are **already fixed in the worktree**. Do not redo them:

| Item | Fix already in the worktree |
|---|---|
| **Recursos page 2,813px wide** (the worst finding of the pass) | `grid` became `flex flex-col`, and the description went from `truncate` to `line-clamp-2`. Confirm on a phone. |
| "Perfil de interface" select at 14px | Now `SeletorNativo` |
| Notificações "Antecedência do aviso" select at 14px | Now `SeletorNativo` |
| Metas number field 80px/40px | Now `ds-numero-medio h-14` |
| Equipe dashed "Convidar pessoa" tile 172px | Now `min-h-20` |
| 404 text "Voltar pra Inbox" | Now "Voltar para Conversas" |
| Conversões "Salvar conexão" hint beside the button in `_form.tsx` | Changed |
| Distribuição: saves outside their cards | Being moved inside the cards |
| Conversões Google Ads card `p-6` | Now `p-4 sm:p-5` |
| Instagram "Inbox" | Gone from `_client.tsx` |

Desktop findings in `revisao-ajustes-1.md` and `revisao-ajustes-2.md` are not repeated unless they are worse on mobile.

**Not reviewable as Marina.** These are not mobile defects; they all hit the shared 404/403 page (C6):

| Screen | What Marina gets | Why |
|---|---|---|
| dados-externos | 404 | `banco_externo` module off |
| ajuste-propostas, ajuste-modelos-de-proposta, ajuste-modelo-de-proposta | 404 | `propostas` module off |
| ajuste-atualizacao | 404 | Platform admin only |
| ajuste-mcp-externo | 403 | Marina lacks the permission |

---

## Shared defects (casing and primitives)

**C1. No screen in the group has body text at the 16px mobile floor.**
- Measured on mobile:
  - row names are 15px;
  - card descriptions and helper text are 13px (`--tipo-secundario`) and 12px (`text-xs`);
  - running paragraphs are 14px (`text-sm`, `--tipo-corpo`).
- Counts of visible text nodes at 13px or less:

  | Screen | Nodes ≤13px |
  |---|---|
  | Etiquetas | 123 |
  | Recursos | 117 |
  | Etapas do funil | 72 |
  | Recuperação | 42 |
  | Distribuição | 41 |
  | Conversões | 28 |
  | Equipe | 23 |

- The worst cases are long helper paragraphs at 12px:
  - Automações (5 lines);
  - Notificações › Nova mensagem (7 lines);
  - Organização › Conversas (6 lines);
  - Marca (9 helpers);
  - Conversões (26 helpers).
- Cause:
  - `--tipo-corpo: 14px`, `--tipo-secundario: 13px` and `--tipo-rotulo: 12px` in `app/interface-nova.css:75-77` are not scoped to `min-width: 64rem`. Only the inherited `body` size is scoped (`:459`).
  - The `sm` button is `text-[13px]` on mobile (`components/ui/button.tsx:50`), so "Ativar", "Salvar" (Segurança), "Abrir" (index), "Editar" (Recuperação) and the 72 tag buttons are 13px.
- Fix:
  - Add a `@media (max-width: 63.99rem)` block in `interface-nova.css` with `--tipo-corpo: 16px; --tipo-secundario: 14px; --tipo-rotulo: 13px`.
  - In `button.tsx:50`, change `sm` from `text-[13px] lg:h-8` to `text-[15px] lg:h-8 lg:text-[13px]`.
  - Replace running-text `text-xs` with `text-[13px] lg:text-xs`.
  - This touches every screen, so measure again after it lands.

**C2. Fields under 16px make the iPhone zoom on focus.**
- Index search "Procurar um ajuste": 15px, `components/settings/IndiceDosAjustes.tsx:231` (`text-[15px] … lg:text-sm`). Fix: `text-[15px]` → `text-base`.
- Agenda › Regras gerais. These are raw inputs that skip the `Input` primitive: 14px text, 38–42px tall (also under 44).
  - "Título da área da agenda": `components/agenda/TituloDaAgenda.tsx:16` (`p-2 text-sm`).
  - `field` in `components/agenda/ConfiguracaoDoServico.tsx:19` and `components/agenda/ReservasColetivas.tsx:15` (`p-2 text-sm`).
  - `components/agenda/PrazosDePresenca.tsx:49/64/89` (`ml-2 w-24 rounded-md border p-2`).
  - `components/agenda/DiasBloqueados.tsx`: five `mt-1 rounded-md border p-2` fields.
  - Fix: use `<Input>` (16px and 44px on mobile, 14px and 36px from `lg`) and `SeletorNativo`.

**C3. The top bar has no backdrop, so scrolled text shows between its pills.**
- When you scroll, card text passes behind and between the "CS" mark, the search pill, the bell and the avatar.
- Seen at the end of scroll: "Contatos: 41" between the bell and the avatar on Etiquetas; "padrão" on Marca; a URL on Conversões; the "Financeiro" row on the index.
- It reads as a collision on every long screen.
- Source: `components/shell/TopBar.tsx:28` (`sticky … pointer-events-none`, no surface on purpose).
- Fix, mobile only: `max-md:bg-[linear-gradient(var(--color-bg)_65%,transparent)]`, or `max-md:bg-bg/85 max-md:backdrop-blur-md`.

**C4. Tab rails cut labels mid-word with no edge cue.**
- Every Ajustes screen shows "Equi|", "Avança|", "|onta" or "|at da equipe".
- Conversões' second rail is 908px wide in a 356px box. Two of its four tabs, "Saúde do envio" and "Histórico de envios", are fully off-screen.
- LGPD's filter row cuts the third chip to "Prazo:" (`app/app/lgpd/requests/RequestsTable.tsx:147`).
- Source: `components/ui/segmentado-classes.ts:19` (`ds-trilho … overflow-x-auto … [scrollbar-width:none]`).
- Fix: on mobile, add `[mask-image:linear-gradient(to_right,transparent,#000_20px,#000_calc(100%-20px),transparent)]` and `scroll-px-6`, so the auto-scroll to the active tab leaves its neighbour visible. For the LGPD chips, `flex-wrap` also works: three chips fit in two lines.

**C5. At the end of the scroll the last card stops about 6px under the raised "+".**
- Pixel scan at the end of scroll:

  | Element | Top/bottom edge |
  |---|---|
  | Pill of the bottom bar | top at y=769 |
  | Raised "+" | top at y≈757 |
  | Last card | bottom at y≈751 |

- Worst on Conexões: the outlined "Conectar canal" ends about 4px from the "+".
- Source: `pb-area-segura` = `max(var(--space-6), env(safe-area-inset-bottom))`, at `app/globals.css:668`.
- Fix: give `<main>` `max-md:pb-10` (40px), or use `max(var(--space-10), …)` below `md`.

**C6. The 404/403 page traps the user on mobile.**
- It renders outside the app shell, with no bottom bar and no menu.
- The card has 32px padding (`p-8`), and the 24px title wraps to two lines ("404 — Página não / encontrada").
- "Voltar" links to `/` (the public site), not back.
- It shows on 6 screens of this group.
- Source: `app/not-found.tsx:20-37` and `app/403/page.tsx`.
- Fix:
  - add an `app/app/not-found.tsx` that renders inside the shell;
  - change the "Voltar" href from `/` to `router.back()`, or to `/app`;
  - use `text-xl sm:text-2xl` for the title and `p-6 sm:p-8` for the card.

---

## By screen (mobile only)

### ajuste-indice — cel
- Only C2 (search 15px) and C4. Rows are 48px, the end of scroll clears the bar, and nothing is cut. No other defect.

### equipe-da-empresa — cel
1. **The "Aceito" badge falls onto its own line in 3 of 4 cards.** "Atendente" select (150px) + "Interface Completa" pill (146px) fill the 326px row, so the status badge wraps alone. Those cards are 202px tall, against 172px for Marina's, whose narrower "Administrador" badge keeps all three on one line. Source: `app/app/team/_components/TeamMembersClient.tsx:321` (`flex flex-wrap items-center gap-2`). Fix: render `situacao(m)` next to the name (inside the `min-w-0 flex-1` block at `:311`, after the email). The control row then holds role and interface only.

### convidar — cel
1. **The "Emails" textarea is 234px tall** (`rows={8}`), about 30% of the viewport, for a two-line placeholder. Source: `app/app/team/invite/_components/InviteForm.tsx:115`. Fix: `rows={4}`.
2. **"Enviar convites" is about 230px below the fold.** It sits at y≈1,040 under the bottom bar, and the mobile header shows no action. Worse than desktop. Fix: send it to the header through `NoCabecalho` + `BotaoDoCabecalho`.
3. **Two 12px help paragraphs** (`text-xs`) in the Interface block (C1). Source: `components/team/InterfaceEditor.tsx:39` and `:58`.

### extensoes — cel
1. **Search and category filter both cut.** The placeholder reads "Buscar por nome ou…", and the select shows "Todas as catego" with the chevron touching the text. The grid gives the select a fixed 152px. Source: `components/extensions/ExtensionCatalog.tsx:102` (`grid-cols-[minmax(0,1fr)_9.5rem]`). Fix: `grid-cols-1 sm:grid-cols-[minmax(0,1fr)_14rem]`, which stacks both at full width on the phone.

### dados-externos — cel
404 (module off). See C6.

### lgpd — cel
- The third filter chip is cut at the edge (C4). Empty state is fine. No other defect.

### ajuste-perfil — cel
1. **"Salvar" in the header saves a form that is not on screen.** On the phone the screen shows the summary list, and the form stays `max-md:hidden` until a row is tapped. Yet the header carries a blue "Salvar" from the first paint, so a primary action does nothing visible. Organização, built the same way, has no header button. Source: `app/app/settings/profile/_form.tsx:84` (`<NoCabecalho>`), and `components/settings/ResumoNoCelular.tsx:76`. Fix: on mobile, render the header button only while `editando` is true (lift the state, or pass it down), or hide it with `max-md:hidden` and keep an in-form save for the edit view.
2. **Avatar 128px (initial 40px) plus 20px name and email.** That makes about 250px of hero before the first row. Source: `app/app/settings/profile/_resumo.tsx:62` (`h-32 w-32 [&>span]:text-[40px]`) and `:65` (`text-[20px]`). Fix: `h-20 w-20 [&>span]:text-[28px]` and `text-[17px]`.

### ajuste-seguranca — cel
1. **"Exigir da equipe" stacks three blocks of 13px text** (4, 4 and 5 lines), two of them *after* the full-width disabled "Salvar". You read the rules after the button. Source: `app/app/settings/security/_client.tsx` (the two `text-[13px]` paragraphs after the save). Fix: put them above the fields, or collapse them into a "Como funciona" `<details>`. They also fall under C1.
2. **The voice warning box loses width to nesting.** It is 10 lines of amber text inside a `p-6` card plus a `p-4` box, so the text column is 278px. The desktop review flagged the `p-6`. On the phone this is the densest block of the screen. Fix: `p-6` → `p-4` (`components/voice/PainelDeChamadaDeVoz.tsx:130/147`), and show the second paragraph only behind "Leia antes de ligar".

### ajuste-avisos — cel
1. **The "No app" header wraps to two lines.** The channel columns are 76px with `px-4`. Source: `app/app/settings/notifications/_client.tsx:36` (`CELULA_DO_CANAL = "px-4 …"`). Fix: `px-2 whitespace-nowrap sm:px-4`.
2. **"Nova mensagem" crowds two 12px notes into the 180px label column** beside the switches: 7 lines of `text-xs`, which makes that row 165px tall against 69px for the others. Source: `_client.tsx:145-153`. Fix: move both notes below the table as a footnote line.

### ajuste-aplicativo — cel
No mobile defect. Desktop: the address is missing.

### ajuste-empresa (Organização) — cel
1. **The summary list cuts the label itself: "Razão soc…".** The value is also cut, "Clínica Sorriso Odontologi…". The value is capped at 50vw (195px) and `shrink-0`, so the label gets squeezed. Source: `components/settings/ResumoNoCelular.tsx:58` (`max-w-[50vw] truncate`) and `components/ui/lista-agrupada.tsx:95` (title `block truncate`). Fix: value `max-w-[50vw]` → `max-w-[42vw]`, and give the summary title `shrink-0 whitespace-nowrap` (labels are short and should never truncate).
2. **"Fuso: Sao Paulo" without the accent.** Perfil shows "São Paulo". Source: `app/app/settings/tenant/_form.tsx:290` (`cidadeDoFuso(form.timezone)` turns the IANA id into "Sao Paulo"). Fix: reuse the label logic from `profile/_resumo.tsx:75-78` (`oferecido.rotulo` without the parenthesis).
3. **Worse than desktop: two blue buttons at full width (326px) on one screen,** "Aplicar interface" and "Aplicar regras de atendimento", plus the full-width red "Apagar todos os dados…". Source: `app/app/settings/tenant/_interface.tsx:129` and `_inbox.tsx:85` (`w-full sm:w-auto`). Fix: `variant="secondary"` until the card is dirty, and `self-end w-auto` on mobile.

### ajuste-marca — cel
1. **"O que isto ainda não muda" is about 650px of 14px bullets** (7 items) at the end of the page. Source: `app/app/settings/marca/_form.tsx:687-688`. Fix: wrap it in a `<details>` on mobile, with the summary "O que ainda não muda (7)".
2. **Helper text under every field is 12px** (9 nodes, C1).

### ajuste-tipos-de-agenda — cel
1. **Worse than desktop: the type chips wrap in 6 of 7 rows** (row height 70 → 97px). Gear and chevron take about 90px of a 358px row. Fix as on desktop (`app/app/settings/tenant/agenda/_client.tsx`, the two trailing buttons): on mobile keep only the chevron, and move "Configurar" into the panel.
2. **The Regras gerais fields are 38–42px tall, and some are 14px text.** See C2.

### ajuste-funis — cel
1. **Each stage is a 635px stack of 8 controls.** Five stages fill about 3,200px, and the page is 5,145px. Three nested boxes leave a 292px column: card `p-4`, bordered `ul`, then `li` `p-4`. Source: `app/app/settings/tenant/pipelines/_stages.tsx:519` (`rounded-md border border-border`) and the `li` just below (`flex flex-col gap-3 p-4`). Fix: on mobile, show the stage as a collapsed row (number, name, chance, chevron) that opens one at a time. As a minimum, add `max-sm:border-0` on the `ul` and `max-sm:px-0` on the `li`.
2. **The label "Nome da coluna (clique para renomear)" makes no sense on touch, and the field is a plain input anyway.** Source: `_stages.tsx:204`. Fix: "Nome da coluna".
3. **"Arquivar" is a ghost button centred alone,** while everything else is left-aligned. Fix: `self-start` in the stacked layout (the `LARGURA.arquivar` button).

### ajuste-financeiro — cel
No mobile defect beyond C1. The parts menu wrapping onto two lines is deliberate (comment at `financeiro/_client.tsx:171`).

### ajuste-propostas, ajuste-modelos-de-proposta, ajuste-modelo-de-proposta — cel
404 (module off). See C6. The index still links "Modelos de proposta" (desktop finding).

### ajuste-whatsapp (Conexões) — cel
1. Worst case of C5: "Conectar canal" ends about 4px under the raised "+". The rest follows the desktop findings. No other mobile defect.

### ajuste-metas — cel
No mobile defect left: the 80px field was fixed while I worked.

### ajuste-etiquetas — cel
1. **Worse than desktop: 18 rows × 4 grey 44px pills = 72 buttons.** The card is 2,186px tall, and "Excluir" is the same grey as "Cor". Source: `app/app/settings/tags/_painel.tsx:404` (`grid grid-cols-4 gap-1.5`). Fix: on mobile, one "…" button per row opening Cor, Renomear, Juntar and a red Excluir. Rows go to about 64px and the card to about 1,150px.
2. **The search row is cramped.** The 174px input cuts "Buscar etiquetas", and "18 etiquetas" sits flush against the right edge. Source: `app/app/settings/tags/page.tsx` (`form … flex flex-wrap items-center gap-3`). Fix: give the count `max-sm:basis-full`, or drop the "Buscar" button on mobile (Enter submits).

### ajuste-modelos-de-mensagem — cel
No defect.

### ajuste-central-de-ajuda — cel
No defect.

### ajuste-atendimento (Distribuição) — cel
1. **"Horário de funcionamento" rows break: the closing time wraps alone under the checkbox.** The parts add up to 428px in a 326px column: label `w-32` + input `w-32` + "até" + input `w-32`. The 7 days become 12 ragged lines, and "até" clings to the right end of the first line. Source: `app/app/settings/atendimento/_horario-form.tsx:93`, `:108` and `:117`. Fix: on mobile, put the day label on its own line (`w-full sm:w-32`), then the two times in a `grid grid-cols-[1fr_auto_1fr] items-center gap-2` row.
2. **Day checkboxes are 16×16 inside a 20px-tall label,** so the target is 128×20. Source: `_horario-form.tsx:93` and `:100`. Fix: `min-h-11` on the label.
3. **Raw code: "Fuso da empresa: America/Sao_Paulo".** Source: `_horario-form.tsx:83`. Fix: use the timezone label (as in Perfil).
4. **The flow pills "Cliente novo → Fila aberta → Quem assumir primeiro" wrap so that an arrow starts the second line alone.** Source: `app/app/settings/atendimento/_caminho.tsx:61` (`flex flex-wrap`). Fix: `max-sm:flex-col max-sm:items-start` with the arrows turned down (`max-sm:rotate-90`).
5. **The "Pergunta" textarea cuts the 4th line of its own default text** ("…sendo 1 muito ruim e 5 excelente" is hidden). Source: `_csat-form.tsx:61` (`rows={3}`). Fix: `rows={4}`, or `field-sizing-content`.
6. The page is 6,235px of mostly 12–13px explanation (C1). The saves floating between cards are being moved inside them in the worktree.

### ajuste-automacoes — cel
Only C1 (the 5-line explanation is 12px). No other defect.

### ajuste-recuperacao — cel
1. **Worse than desktop: the step cards stack in one column.** Each is a 232px card (Dia N at 24px/300, a badge, the same 3-line message, a centred "Editar"), adding up to about 4,200px of near-identical cards. "Editar" is centred while the rest of the card is left-aligned. Source: `app/app/settings/recuperacao/_form.tsx:363` (`Card … flex h-full flex-col gap-3 p-4`). Fix: on mobile, use a compact list row per step: "Dia 30 · WhatsApp", a one-line preview with `truncate`, and a chevron.

### ajuste-email — cel
No mobile defect. The "Criar a senha de app no Google" link is a 16px-tall target, but it is an inline link in a paragraph.

### ajuste-instagram — cel
No mobile defect.

### ajuste-chat-do-site — cel
No mobile defect.

### ajuste-canal-oficial — cel
No defect.

### ajuste-meta-ads — cel
No mobile defect (see the opinion on the header save).

### ajuste-conversoes — cel
1. **"Desligar faz o endereço parar de responder." runs into the switch** with about a 2px gap. Source: `app/app/settings/conversoes/_formCapturaDeUtm.tsx:177` (`flex items-center justify-between`). Fix: add `gap-4`, and give the text block `min-w-0 flex-1`.
2. **The hint beside "Salvar endereço de captura" is 7 lines of 12px squeezed into a 90px column.** Source: `_formCapturaDeUtm.tsx:217` (`flex items-center gap-3`). Fix: `flex flex-col items-start gap-2 sm:flex-row sm:items-center`.
3. **The second rail hides two of its four tabs** (C4).
4. The page is 6,267px. "Script para instalar no site" alone is 6 paragraphs (about 650px). (opinion: collapse the how-to paragraphs on mobile.)

### ajuste-cobranca — cel
No mobile defect (desktop: card title and padding).

### ajuste-recursos — cel
- **Measured at 12:30:** the page was 2,813px wide. The single-column `grid` grew to the min-content of the `truncate` descriptions, so every card was 2,881px wide, the text ran off the right edge, and the mobile viewport zoomed out (`innerHeight` read 3,376).
- **In the worktree now:** `page.tsx:105` is `flex flex-col` and `LinhaDeRecurso.tsx:73` is `line-clamp-2`, which removes that cause.
- **Confirm on a phone** before closing.
- If any `grid` comes back here, it needs `grid-cols-1` (minmax(0,1fr)).

### ajuste-chaves-de-api — cel
No defect.

### ajuste-configuracao-guiada — cel
1. **The "Próximo passo" card uses `p-5`** (its text starts at x=36), against 16px on the cards above (text at x=32). DESIGN gives 16px inner padding on mobile. Source: `app/app/settings/configuracao-guiada/page.tsx:185`. Fix: `p-4 sm:p-5`.

### ajuste-assistente-externo — cel
No defect.

### ajuste-mcp-externo — cel
403. See C6.

### ajuste-telefonia — cel
No defect.

### ajuste-atualizacao — cel
404 (platform admin only). See C6.

---

## Opinion (debatable)

- **The header save is a text pill on mobile** ("Salvar" on Perfil, Marca, Meta Ads and Recuperação, disabled on two of them at first paint). §28 asks for the single header action as a 44px blue circle with an icon, as the "+" screens do. Either accept text pills for save, and note it in DESIGN, or use a check-icon circle.
- **The index's white checklist circle** next to the "Ajustes" title has no label, and its meaning (Configuração guiada) is not obvious.
- **Etiquetas:** the amber "em uso, fora do vocabulário" badge on 11 of 18 rows is heavier on mobile because it sits on its own line under each name.

---

## Top 10 (what most improves how this group breathes on a phone)

1. **C1, mobile type tokens**
   - What: `--tipo-corpo/secundario/rotulo` → 16/14/13 below 64rem; `sm` button text 15px; no running `text-xs`.
   - Where: `interface-nova.css:75-77`, `button.tsx:50`.
2. **Funis: collapse each 635px stage on mobile** and drop the double border.
   - Where: `_stages.tsx:519`.
   - Effect: about 3,000px less.
3. **Etiquetas: one "…" per row instead of four 44px pills.**
   - Where: `tags/_painel.tsx:404`.
   - Effect: card 2,186 → about 1,150px.
4. **Recuperação: compact list rows for the steps.**
   - Where: `recuperacao/_form.tsx:363`.
   - Effect: about 4,200 → about 1,300px.
5. **Distribuição: the opening-hours row as day line + two-time grid.**
   - Where: `_horario-form.tsx:93/108/117`.
   - Also: 44px checkbox labels.
6. **C5: 40px bottom reserve under `md`.**
   - Where: `globals.css:668`.
   - Effect: last cards stop colliding with the raised "+" on every long screen.
7. **C3: a fade band behind the mobile top bar.**
   - Where: `TopBar.tsx:28`.
   - Effect: no more text showing between the pills.
8. **C4: edge fade and `scroll-px` on `ds-trilho`.**
   - Where: `segmentado-classes.ts:19`.
   - Effect: labels stop being cut mid-word, and the hidden Conversões tabs get a cue.
9. **Organização and Perfil summaries.**
   - Organização: stop truncating the label ("Razão soc…"), at `ResumoNoCelular.tsx:58` and `lista-agrupada.tsx:95`.
   - Perfil: show the header "Salvar" only while editing, at `profile/_form.tsx:84`.
   - Perfil: avatar 128 → 80px, at `_resumo.tsx:62`.
10. **Small cramped fixes.**
    - Equipe: badge beside the name (`TeamMembersClient.tsx:321`).
    - Extensões: stacked filters (`ExtensionCatalog.tsx:102`).
    - Conversões: `gap-4` before the switch and the hint stacked under the button (`_formCapturaDeUtm.tsx:177/217`).
    - Convidar: textarea `rows={4}` (`InviteForm.tsx:115`).
