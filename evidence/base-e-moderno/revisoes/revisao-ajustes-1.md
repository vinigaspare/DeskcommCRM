# Visual review, lote 5: Ajustes group 1 (desktop, light)

19/11/2026. Source: `auditoria-3/desk-claro/*.png` (1440x900, scale 1). Code read in the worktree `base-e-etapa-1-d81d94` (branch `base-e-moderno`, uncommitted lote 5 changes included).

How it was measured: besides reading the screenshots, I ran a read-only Playwright pass against the dev server on `localhost:3000` (same worktree, account `marina.sorriso@exemplo.test`, 1440x900). It recorded `getBoundingClientRect`/`getComputedStyle` for every text above 14px, every control, every card and every heading, plus full-page screenshots. Script: `scratchpad/medir-ajustes-1.mjs`. Output: `scratchpad/med-aj1/medidas.json` and `med-aj1/*-inteira.png`. Nothing in the repository was edited.

Caveat: another session is editing this worktree. One reading (the 15px "Etapa que avisa" on Notificações) came back as 14px on a second probe, so I dropped it. Wherever a size comes from a literal class, I cite the class.

## Coverage

| Screen | Status |
|---|---|
| ajustes | **File missing** (`desk-claro/ajustes.png` does not exist). Skipped. `ajuste-indice` is `/app/settings`. |
| dados-externos, ajuste-propostas, ajuste-modelos-de-proposta, ajuste-modelo-de-proposta | **Not reviewable**: all four show "404 — Página não encontrada" (identical files, 29,973 bytes). Their layouts call `notFound()` while the `banco_externo` and `propostas` modules are off. One related defect does exist (see Índice #2): the index still links to "Modelos de proposta". |
| `relatorio.json` | Not present in `auditoria-3/`, so I had no overflow, CLS or JS-error data from the capture. My own pass found `scrollWidth - innerWidth = 0` on every screen. |
| All the others | Reviewed below. |

---

## Shared defect (shows on 9 screens)

**S1. Breadcrumb glued to the first card.** Screens: Perfil, Segurança, Notificações, App no celular, Organização, Marca, Financeiro, Extensões, LGPD (desk).
- Element: the "Conta › Perfil" trail under the title.
- Problem: the trail is `absolute top-full`, so it sits inside the 24px top padding of `<main>`. Pixel scan on LGPD: the text ends at y=140 and the filter chips start at y=144, a **4px** gap. The text is also 15px, where secondary text should be 13px.
- Source: `components/nautilus/CabecalhoDaTela.tsx:277-288` (`absolute left-4 top-full … text-[15px]`).
- Fix: `text-[15px]` → `text-[13px]`. Then either make the trail take space (`static` with `mt-1`) or give `<main>` `pt-10` when there is a trail. Either way it should get at least 12px above the first card.

---

## Ajustes › Todos (índice) — `ajuste-indice`, desk

1. **Search icon invisible.** In "Procurar um ajuste…" the magnifier is painted *under* the input. The input's `ds-vidro` (backdrop-filter, 72% white) creates a stacking context and comes later in the DOM, so it covers the icon. A 3x zoom crop confirms there is no icon: only a 44px empty indent before the placeholder. Source: `components/settings/IndiceDosAjustes.tsx:184-195`. Fix: add `z-[1]` to the `MagnifyingGlass` className (line 186), or render the icon after the input.
2. **Dead link: "Modelos de proposta" opens a 404.** It is listed under Empresa (y≈1063) while the `propostas` module is off. The parent `/app/settings/tenant/proposals/layout.tsx:14` calls `notFound()`. The catalog entry gates it by `capacidade: "propostas"` and not by `modulo`, unlike its sibling "Propostas". Source: `lib/navigation/catalogo.ts:476-485`. Fix: add `modulo: "propostas"` to that entry.
3. **Search too tall.** It is 56px tall (`md:h-14`) at 15px, against a 36px field scale. Source: `IndiceDosAjustes.tsx:195`. Fix: `md:h-14 md:text-[15px]` → `md:h-11 lg:h-10 lg:text-sm`.
4. **List rows still at the old scale.** The row name is 15px/700 and the value ("Marina", "Clínica Sorriso") is 15px/400. Source: `IndiceDosAjustes.tsx:144-145`. Fix: name `text-[15px] font-bold` → `text-sm font-semibold`. Value `text-[15px]` → `text-sm text-muted-foreground`.
5. **Group headers ("Conta", "Empresa", "Canais", "Avançado") at 15px/600.** These are section labels and should read as secondary. Source: `IndiceDosAjustes.tsx:237` and `:244`. Fix: `text-[15px]` → `text-[13px]`.
6. **"Falta configurar 5" shows only 2 items.** The badge counts `total - feitos` = 5, but the page passes `.slice(0, 2)`, so it reads as a wrong count. Source: `IndiceDosAjustes.tsx:206-208` and `app/app/settings/page.tsx:64`. Fix: badge "2 de 5", or a "Ver os 5" link to `/app/settings/configuracao-guiada` at the end of the list.
7. **"Falta configurar" card padding is 16px vertical against 20px everywhere else**, and its item titles are 15px. Source: `IndiceDosAjustes.tsx:200` (`p-4 md:px-5`) and `:217`. Fix: `p-4 md:px-5` → `p-4 sm:p-5`, and `text-[15px]` → `text-sm`.

## Equipe — `equipe-da-empresa`, desk

1. **Person cards oversized.** Avatar 80px (`sm:size-20`), name 17px/700, card 280x281 for four short lines. 17px is on the "17 → 15" list in DESIGN 29.1. Source: `app/app/team/_components/TeamMembersClient.tsx:287` and `:289`. Fix: `sm:size-20 sm:[&>span]:text-xl` → `sm:size-12 sm:[&>span]:text-base`, and `sm:text-[17px]` → `sm:text-[15px]`. The card then drops to about 200px.
2. **Three "invite" calls to action on one screen.** Header "Convidar" (blue), the dashed tile "Convidar pessoa" (280x172, with a 40px plus) and "Convidar membros" in the empty invites box (y≈915). Sources: `app/app/team/_components/BotaoConvidar.tsx`, `TeamMembersClient.tsx:309-318`, `TeamInvitesClient.tsx:130`. Fix: drop the `secondary` button from the invites empty state. If the tile stays, shrink it to `min-h-0` with a `Plus size={24}`.
3. **Own card out of line with the others.** Marina gets a 24px "Administrador" badge where the others get a 36px role select, so her "Interface Completa" pill sits at y=387 against y=397 in the other cards (10px off). Source: `TeamMembersClient.tsx:166-169`. Fix: wrap the badge in `inline-flex min-h-9 items-center`, or render the same select disabled.
4. **Casing.** The badge says "você" (lowercase) beside "Aceito" and "Administrador". Source: `TeamMembersClient.tsx:260`. Fix: `t("Você")`.
5. **Padding.** Card padding is 16px (`CARTAO`, `p-4`), while the "Convites" card on the same page uses 20px. Source: `TeamMembersClient.tsx:98`. Fix: add `sm:p-5`.

## Convidar — `convidar`, desk

1. **"Interface" legend sits on the top edge of the grey box.** The native `<legend>` straddles the fieldset's top edge (legend y=595 = box top), so "Interface" floats half outside the grey panel. The grey panel is also a box inside the white card. Source: `components/team/InterfaceEditor.tsx:33-34`. Fix: drop `bg-surface-elevated p-4` from the fieldset and turn the legend into a heading (`<legend className="mb-2 text-sm font-semibold">` inside a `contents` fieldset), or keep the panel and add `float-left w-full` to the legend.
2. **Two kinds of select stacked.** "Papel" is the custom 36px white select. "Perfil de interface" is a native 40px select on grey with the browser chevron. Source: `InterfaceEditor.tsx:37-42` (`h-10 … bg-background`). Fix: use `SeletorNativo` (after fix S2 below) or the same `Select` as "Papel".
3. **Main action below the fold.** "Enviar convites" sits at y=883 on a 900px viewport, bottom-left. Source: `app/app/team/invite/_components/InviteForm.tsx:120-128`. Fix: since the screen has a single submit, put it in the header with `<NoCabecalho>`, as Perfil and Marca do.
4. **Leftover English and untranslated label.** "Cole até 20 emails (um por linha) e escolha a role compartilhada." and the label `Emails` (not wrapped in `t()`, no hyphen; "E-mail" everywhere else). Source: `InviteForm.tsx:85` and `:89`. Fix: "Cole até 20 e-mails (um por linha) e escolha o papel de todos." and `t("E-mails")`.
5. **"Voltar para a equipe" is not aligned and has no arrow.** It is a ghost button whose text starts at x=272 while the cards start at x=260 and their content at x=280. Source: `app/app/team/invite/page.tsx:26-28`. Fix: add `<CaretLeft size={14} />` and `-ml-3` so the text lines up with the column.

## Extensões — `extensoes`, desk

1. Breadcrumb (S1): 6px between the trail and the info card.
2. **Info text names "Tarefas" in a way that looks like a link to the Tarefas screen.** "Antes de abrir Tarefas, o acesso…" sounds like the Tarefas area. Source: `components/extensions/ExtensionsManager.tsx:910`. Fix: "Antes de abrir uma guia, o acesso e a ativação são conferidos novamente."

No other defect.

## LGPD — `lgpd`, desk

Only S1: the trail sits 4px above the filter chips. No other defect.

## Perfil — `ajuste-perfil`, desk

1. **Photo is 160px** (`sm:h-40 sm:w-40`, initial 48px). It makes a 200px card for one button. Source: `app/app/settings/profile/_foto.tsx:67`. Fix: `sm:h-40 sm:w-40 … sm:[&>span]:text-[48px]` → `sm:h-20 sm:w-20 sm:[&>span]:text-[28px]`.
2. **"Foto" card laid out differently.** It uses a title-left layout (8rem column, avatar starting at x=432), while the "Seus dados" and "Telefone" cards below put the title on top with content starting at x=280. Source: `_foto.tsx:61-62` (`sm:grid-cols-[8rem_auto_minmax(0,1fr)]`). Fix: title on top, then a row with avatar + actions (`flex items-center gap-4`).
3. **"Seus dados" bottom padding is 28px instead of 20px.** Under `space-y-2`, Radix leaves its hidden `<select>` as the last child, so the visible trigger receives an extra 8px `margin-bottom`. Source: `app/app/settings/profile/_form.tsx:115` and `:137`. Fix: `space-y-2` → `flex flex-col gap-2` on those two wrappers.
4. **Telefone card.** The subtitle is 15px muted (other card subtitles are 13px). The "Token da API4COM" field is 1,116px wide for a token. "Conectar" is a 32px `sm` button, disabled, with no hint. Source: `app/app/settings/profile/_telefone.tsx:76`, `:138-147` and `:154-157`. Fix: `text-[15px]` → `text-[13px]`; field `max-w-md`; default button size, plus a hint line "Cole o token para conectar."

## Segurança — `ajuste-seguranca`, desk

1. **"Nível mínimo" select is 40px/15px next to a 36px input.** Labels sit at y=441 and y=445, so the two labels in one row are off by 4px. Source: `components/settings/SeletorNativo.tsx:21-22` (`h-10 … md:text-[15px]`). Same fix as S2 below.
2. **"Chamada de voz pelo WhatsApp" card breaks the card pattern.** Padding 24px (`p-6`) instead of 20px, so its content starts at x=284 against x=280. Its heading is 14px/600 against 18px/700 on every other card. Source: `components/voice/PainelDeChamadaDeVoz.tsx:130-131` and `:147-149`. Fix: `p-6` → `p-4 sm:p-5`, and `text-sm font-semibold` → `ds-titulo-de-cartao`.
3. **Three button heights on one screen.** "Ativar" and "Salvar" are 32px (`size="sm"`); "Regenerar códigos…" and "Sair de todos os dispositivos" are 36px. "Salvar" also sits beside a 36px input. Source: `app/app/settings/security/_client.tsx:261` (and the "Ativar" button in the same file). Fix: drop `size="sm"`.
4. **Shouting caps.** "bloquear a CONTA" in the warning box. Source: `PainelDeChamadaDeVoz.tsx:160-170`. Fix: "bloquear a conta inteira".

## Notificações — `ajuste-avisos`, desk

1. **The text points to a notice that is at the bottom, not the top.** "Lembretes de tarefa" says "(veja o aviso no topo da página)", but the push notice ("Nesta instalação, os avisos só aparecem com o site aberto.") is the last card (y≈1258). Source: `app/app/settings/notifications/_tarefas.tsx:84`; card order in `page.tsx:87-129`. Fix: move the push status card first in the left column, or change the text to "no fim da página".
2. **Disabled toggles with no reason.** The whole "E-mail" column is disabled and off. The "Celular" column is disabled but drawn on (pale blue), with the reason shown only under the first row. Source: `notifications/_client.tsx:174-191`. Fix: a footnote under the table ("E-mail: ainda não disponível. Celular: liberado pelo navegador.") or a tooltip on each column header.
3. **"Lead" where the rest of the screen says "negócio".** "Lead atribuído a você", "Lead ganho", "Lead perdido", while the Sons card says "Quando um negócio entra…". Source: `_client.tsx:40-42`. Fix: "Negócio atribuído a você", "Negócio ganho", "Negócio perdido".
4. **Raw codes in accessible names.** The toggles are labelled "… via email", "… via in_app", "… via push". Source: `_client.tsx:175`, `:181` and `:187`. Fix: `via ${t("E-mail")}`, `t("No app")`, `t("Celular")`.
5. **Mismatched controls.** "Antecedência do aviso" is a bare native select with the browser chevron. Source: `_tarefas.tsx:106-108`. Fix: `SeletorNativo`. Also, the "Lembretes de tarefa" row labels are 15px/500 while the table rows above are 14px. Source: `_tarefas.tsx:35` (`ROTULO_DA_LINHA`). Fix: `text-[15px]` → `text-sm`.
6. **Number split from its unit.** "…WAV de até 1" / "MB." wraps across lines in the 320px Sons card. Source: `_sons.tsx:96`. Fix: use a non-breaking space in "1 MB" (`1 MB`).

## App no celular — `ajuste-aplicativo`, desk

1. **Step 1 says "Abra este endereço no navegador do celular." but no address is shown** (no URL, no copy button, no QR). Source: `app/app/settings/aplicativo/_client.tsx:220`. Fix: render `location.origin` in a mono pill with a "Copiar" button under step 1 (it is read after mount, as in line 20).
2. **Body at 15px** (`text-[15px]` on the card). Source: `_client.tsx:50`. Fix: `text-[15px]` → `text-sm`.

## Organização — `ajuste-empresa`, desk

1. **Extra 8px under every select row.** Field wrappers measure 62px for text inputs and 70px for selects (Fuso/Idioma, Moeda/País), so the row rhythm jumps from 78px to 86px. Same cause as Perfil #3. Source: `app/app/settings/tenant/_form.tsx:122`, `:137`, `:155` and `:179`. Fix: `space-y-2` → `flex flex-col gap-2`.
2. **Three blue fills stacked down one page.** "Salvar", "Aplicar interface" and "Aplicar regras de atendimento", plus the red "Apagar…", compete as the main action. Source: `_form.tsx:276`, `_interface.tsx`, `_inbox.tsx`. Fix: card buttons `variant="secondary"` until their card has unsaved changes, then primary.
3. **"Menu lateral": box in a box, legend on the edge, native 40px select at 1,084px wide.** Same component as Convidar #1 and #2 (`components/team/InterfaceEditor.tsx:33-42`).
4. **"Conversas": grey row inside the card with 12px padding** (`p-3`). Its toggle ends at x=1384 while the "Limpeza automática" toggle above ends at x=1396 (12px apart). Source: `app/app/settings/tenant/_inbox.tsx:62` (`rounded-lg bg-surface-elevated p-3`). Fix: drop the grey box and render the row like "Limpeza automática" (label left, switch right, flush with the card padding).
5. **"Limpeza automática" does not line up with the "Retenção de mídia" field next to it.** The label is at y=593 against 573, and the switch is vertically centred on nothing. Source: `_form.tsx:236` (`self-end py-1`). Fix: `self-end py-1` → `self-start pt-6`, so the switch lines up with the input. (The text is fine.)
6. Text: "URL política de privacidade" → "URL da política de privacidade". Source: `_form.tsx` (field near line 264).

## Marca — `ajuste-marca`, desk

1. **"Botão principal" cut to "Botão princ…" in both preview themes.** There is room if the themes stack. Source: `app/app/settings/marca/_form.tsx:177` (`grid grid-cols-2`) and `:195` (`truncate`). Fix: `grid-cols-2` → `grid-cols-1` inside the 20rem card, or shorten the button padding to `px-2.5` and remove `truncate`.
2. **"Prévia" card starts 16px lower than the main card** (y=160 against 144). `lg:sticky lg:top-4` is measured from the scroller's padding edge, so it is pushed down at rest. Source: `_form.tsx:549`. Fix: `lg:top-4` → `lg:top-0`.
3. **Colour swatch 40px next to a 36px input.** Source: `_form.tsx:414` and `:463` (`h-10 w-10`). Fix: `h-9 w-9`.
4. **"Sem logo próprio…" preview tiles are 383x95 for a 14px name.** Two large empty slabs. Source: `components/branding/CampoDeLogo.tsx:438` (`h-24`). Fix: `h-24` → `h-16` (64px).

## Tipos de agendamento — `ajuste-tipos-de-agenda`, desk

1. **"Procedimento" chip wraps to a second line** in Clareamento and Limpeza. Row height goes from 70px to 97px in the same list. The 22rem column loses 72px to two icon buttons. Source: `app/app/settings/tenant/agenda/_client.tsx:745` (`minmax(0,22rem)`) and the two buttons around `:905-925`. Fix: keep a single trailing affordance (the chevron opens the panel; move "Configurar" into the panel). That frees 36px and keeps the chips on one line. Otherwise widen to `minmax(0,26rem)`.
2. **Two icons per row, gear "Configurar" and chevron "Editar", with no visible difference in meaning.** Same source and fix as #1.
3. **Old scale.** Intro text 15px (wraps with "cliente." alone on the second line); type names 15px/700; collapsible rows "Contas e calendários Google" and "Regras gerais da agenda" are 56px tall at 15px/600. Source: `_client.tsx:733`, `:816` and `:103`. Fix: `text-[15px]` → `text-sm` on all three; `min-h-14` → `min-h-14 lg:min-h-12`.
4. **Same screen, two names.** The Ajustes index calls it "Tipos de agendamento" (and the sibling "Aviso de agendamento"). Opening it lands in the Agenda shell under the tab "Tipos de horário" ("Avisos"). Source: `lib/navigation/catalogo.ts:433` and `:453` against `lib/nautilus/menu-novo.ts:146`. Fix: use one name in both places.

## Etapas do funil — `ajuste-funis`, desk

1. **Stage rows are about 345px tall.** The stats sentence ("Sem dados no período… 64 negócios nesta etapa agora, mediana de 69,6 h…") is crammed into the 124px "Chance de fechamento" column, which makes it 11 lines of 12px text. The page is 2,961px tall for five stages. Source: `app/app/settings/tenant/pipelines/_stages.tsx:190` (`chance: "sm:w-[124px]"`), with the stats `<p>` at `:316` and `:580` rendered inside that cell. Fix: move the stats paragraph out of the cell into a full-width line under the row (next to "Janela de esfriando"). The rows drop to about 150px.
2. **Raw slug on screen.** "Pacientes /pacientes". Source: `pipelines/_client.tsx:393`. Fix: remove the slug line.
3. **Title said twice.** The trail reads "Mais › Etapas do funil" and right below it an h2 "Etapas do funil" with a subtitle. No other settings screen has an in-page title. Source: `app/app/settings/tenant/pipelines/page.tsx:72`. Fix: keep the trail and drop the h2 (keep it `sr-only`).
4. **Box inside box inside card.** Stages sit in a bordered `ul` inside the card, and the mapping sits in a grey `ul` inside the same card. The card padding is 24px (`p-6`), against 20px elsewhere. Source: `_stages.tsx:503`, `_mapping.tsx`, `_client.tsx:390`. Fix: `sm:p-6` → `sm:p-5`, and drop the `border` of the stage list (keep `divide-y`).
5. **Leftover English and grammar.** "Para onde o card vai em cada passo", "Não mover o card", "Novo lead", and "Janela de esfriando". Source: `_mapping.tsx:258` and `:323`, `lib/leads/agent-mapping.ts:50`, `_stages.tsx:679` and `:1008`. Fix: "cartão", "Novo contato" (or "Novo negócio"), "Janela de esfriamento".
6. **Unit text clings to its input.** In "0 dias 0 horas" the units sit 4px from the inputs. Source: `_stages.tsx:1010` (`inline-flex items-center gap-1`). Fix: `gap-1` → `gap-2`.

## WhatsApp (opens Conexões) — `ajuste-whatsapp`, desk

1. **Group headers are larger than the items they group.** "WhatsApp por QR", "WhatsApp oficial", "Redes sociais" and "Outros canais" are 16px/600 (`lg:text-base`); items are 15px. Source: `components/connections/ListaDeCanais.tsx:130` and `:227`. Fix: header `lg:text-base` → `lg:text-[13px] lg:text-muted-foreground`, item `lg:text-[15px]` → `lg:text-sm`.
2. **Header and item with the same name.** "WhatsApp por QR" over a single "WhatsApp por QR" item, and "Redes sociais" over "Redes sociais". Source: same list, group data in `ListaDeCanais.tsx`. Fix: hide the group header when the group has one item, or rename the item.
3. **List card padding is 12px** (`lg:p-3`); the detail card next to it uses 20px. Source: `ListaDeCanais.tsx:109`. Fix: `lg:p-3` → `lg:p-4`.
4. **Info pill drawn differently from Extensões.** Here it is a blue-grey pill (`bg-info-bg`, 13px); in Extensões it is a white card with a blue icon. Source: `components/connections/MolduraDeConexoes.tsx:51` against `components/extensions/ExtensionsManager.tsx:907`. Fix: pick one info pattern for both.

## Financeiro — `ajuste-financeiro`, desk

1. **Every select is 40px/15px; the name inputs next to them are 36px/14px.** That includes "Caixa", "Decidir depois", "Entrada ou saída?", and two selects in "Todo mês". Same cause as S2 below (`SeletorNativo`, used in `financeiro/_pecas.tsx` and `_recorrencias.tsx`).
2. **Stepper pills are 44px** (`min-h-11`) at desktop. Source: `app/app/settings/tenant/financeiro/_client.tsx:180`. Fix: add `lg:min-h-9`.
3. **"Adicionar conta", "Adicionar forma" and "Adicionar plano" are grey and disabled with no hint.** Fine as a pattern, but the label could say what is missing. (Opinion; listed at the end.)

---

## Cross-screen consistency (the four things asked)

**S2. Native select at the old scale.** `components/settings/SeletorNativo.tsx:21-22` draws `h-10` (40px) and `md:text-[15px]`. Every other field and select is 36px/14px. It shows on Segurança, Financeiro (5 selects) and E-mail. Fix: `h-10 min-h-11 … lg:min-h-0` → `h-10 min-h-11 lg:h-9 lg:min-h-0`, and `md:text-[15px]` → `md:text-[15px] lg:text-sm`. Then use it in `InterfaceEditor.tsx` and `_tarefas.tsx`, which still draw bare `<select>`.

**Section headers.** Card titles mostly use `ds-titulo-de-cartao` (18px/700), but:
- Voice panel: 14px/600 (`PainelDeChamadaDeVoz.tsx:131`);
- Funis: "Etapas deste funil" and "Para onde o card vai…" are 14px/600 sub-headings, and the page adds its own 18px h2 (`pipelines/page.tsx:72`);
- Index group headers: 15px/600 muted;
- Conexões group headers: 16px/600;
- Invite and Organização legend "Interface": 14px/500 on the box edge.
- Heading level drifts too: h2 on Segurança, Notificações, Organização, Marca and Financeiro; h3 on Perfil, Convidar and App.

Rule: card title = `ds-titulo-de-cartao` h2; section label above cards = 13px/600 muted.

**Field widths.**
- Perfil and Organização use a two-column grid (550px fields).
- Marca uses one 780px field, then 144px hex fields.
- Convidar uses 530px.
- Segurança has a 921px select beside a 96px input.
- Perfil's token field is 1,116px.

Rule: two-column grid on wide cards; any lone field `max-w-md`.

**Save button position.** DESIGN §22 says: header when the screen has one save, inside each card when it has several. What ships:
- header: Perfil, Marca;
- card, bottom-right, 36px: Organização (×3);
- inline right of the field, 32px: Segurança;
- bottom-left, 36px, below the fold: Convidar;
- bottom-left, 32px: Perfil › Telefone;
- autosave: Notificações;
- bottom-right, disabled: Funis.

Fix: Convidar moves to the header (single submit). In-card saves always bottom-right, default 36px (Segurança, Telefone).

**Card padding.**
- Standard is 20px (`p-4 sm:p-5`).
- 24px: Funis (`_client.tsx:390`) and Voice panel (`PainelDeChamadaDeVoz.tsx:130,147`).
- 16px: Equipe cards (`TeamMembersClient.tsx:98`) and "Falta configurar" (`IndiceDosAjustes.tsx:200`).
- 12px: Conexões list (`ListaDeCanais.tsx:109`) and the grey inner row on Organização › Conversas (`_inbox.tsx`).

Grey inner boxes inside white cards also show on Convidar, Organização (×2), Funis and Tipos de agendamento forms.

---

## Opinion (debatable, kept apart)

- Conexões shows "Conectar canal" twice (header primary, outline at the foot of the list) plus a disabled "Conectar novo WhatsApp". The code says the duplicate is on purpose (`MolduraDeConexoes.tsx:138`). Still, three connect buttons in one view is a lot.
- Financeiro: the disabled "Adicionar …" buttons could say "Dê um nome para adicionar".
- Índice: in "Todos" the "Avançado" group is a lone collapsed caret at the bottom left, while "Avançado" is also a tab at the top. It reads like a leftover.

---

## Top 10 fixes that most improve breathing (this group)

1. **Breadcrumb room** (`CabecalhoDaTela.tsx:277-288`): the trail sits 4px from the first card on 9 screens; give it in-flow space and 13px text.
2. **Funis stats out of the 124px column** (`_stages.tsx:190/316/580`): stage rows go from about 345px to about 150px, and the page loses about 1,000px.
3. **`SeletorNativo` to 36px/14px** (`SeletorNativo.tsx:21-22`): fixes Segurança, Financeiro and E-mail in one line.
4. **`space-y-2` → `flex flex-col gap-2` around Radix selects** (`tenant/_form.tsx:122/137/155/179`, `profile/_form.tsx:115/137`): removes the stray 8px under each select row.
5. **Perfil photo 160px → 80px and title on top** (`profile/_foto.tsx:61-67`): the card drops from 200px to about 130px and lines up with the cards below.
6. **Equipe cards: avatar 80 → 48, name 17 → 15, one invite call to action** (`TeamMembersClient.tsx:287/289/309-318`, `TeamInvitesClient.tsx:130`).
7. **Índice at scale: search 56 → 40, rows and values 15 → 14, group labels 15 → 13** (`IndiceDosAjustes.tsx:144/145/195/237/244`).
8. **`InterfaceEditor` without the grey box, broken legend and 40px native select** (`components/team/InterfaceEditor.tsx:33-42`): fixes Convidar and Organização › Menu lateral.
9. **One card padding (20px) and one card title style** (Voice panel `p-6`/14px, Funis `p-6`, Equipe `p-4`, Conexões `p-3`).
10. **Tipos de agendamento: one trailing icon per row and 14px text** (`agenda/_client.tsx:733/816/905-925`): chips stop wrapping and every row is the same 70px.

Most serious non-spacing defects, for triage: the index links "Modelos de proposta" to a 404 (`catalogo.ts:476-485`); App no celular asks you to "open this address" without showing one (`aplicativo/_client.tsx:220`); the index search icon is hidden under the glass (`IndiceDosAjustes.tsx:184-195`); Notificações points to a notice "at the top" that is at the bottom (`_tarefas.tsx:84`).
