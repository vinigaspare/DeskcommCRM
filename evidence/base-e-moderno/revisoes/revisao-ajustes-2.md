# Visual review, lote 5: Ajustes group 2 (desktop, light)

Scope: the 21 desktop screenshots in `auditoria-3/desk-claro/` (taken at 12:11). All 21 files were there. `auditoria-3/relatorio.json` does not exist, so I have no overflow, CLS or JS numbers. I measured with Playwright (`getBoundingClientRect` and `getComputedStyle`) at 1440x900 against the running `next dev`, logged in as marina.sorriso. I also took full-page captures, because 8 of these screens run past 900px. I did not edit any repository file.

**HEAD moved while I worked.** Commit `6bc142ca1` ("lote 5, base") landed at 12:24, after the screenshots were taken. I measured again on it. These items in the screenshots are **already fixed in HEAD**, so do not redo them:
- `EmptyState` headline and subcopy at 15px: now 14 and 13 (Central de ajuda, Chaves de API, Atendimento).
- Body text at 15px: now 14 in Instagram, Chat do site, Conversões (top info card), the Atendimento radio titles, the Recursos row titles and the Configuração guiada list and back link.
- Breadcrumb: now 13px, with 28px above the first card.

Everything below was still present in HEAD at 12:30. Line numbers are from HEAD.

Not reviewable:
- **ajuste-atualizacao**: 404 "Página não encontrada". The page calls `notFound()` for anyone who is not a platform admin (`app/app/settings/atualizacao/page.tsx:16`).
- **ajuste-mcp-externo**: 403 "Sem permissão". The page redirects to `/403` for non-platform-admins (`app/app/settings/servidor-mcp-externo/page.tsx:37`).

Two screens redirect out of Ajustes, so the review covers what they land on:
- **ajuste-modelos-de-mensagem** (`/app/settings/templates`) lands on `/app/connections?aba=oficial&sub=templates`.
- **ajuste-canal-oficial** lands on `/app/connections?aba=oficial`.

---

## Cross-screen inconsistencies (referred to below as X1–X6)

**X1 Save button position. There are seven patterns across these 19 screens.** DESIGN.md §22 says: put the save in the header when the screen has one save, and inside each card when it has several.
- Header, top right: Recuperação ("Salvar recuperação"), Meta Ads ("Salvar").
- Inside the card, bottom right: Metas (both cards), Telefonia (both cards).
- Inside the card, bottom left: Email ("Testar e conectar"), Etiquetas (contato interno), Conversões ("Salvar conexão" ×2, "Salvar endereço de captura" ×2).
- Inside the card at full width (796px): Canal oficial ("Validar e conectar").
- **Outside the cards, floating between them:** Atendimento ("Salvar", "Salvar assinatura", "Salvar horário", "Salvar pesquisa", "Salvar macros"). This one breaks the rule.
- Inline next to a field, as a small 32px/13px button: Atendimento "Salvar janela".
- No save (the switch saves on its own): Automações, the last two cards of Atendimento.

Fix: inside the card, bottom right, behind a `border-t pt-4` divider. Telefonia already does this (`voip-trunk/_horario-da-ia.tsx:252`, `flex justify-end border-t border-border pt-4`). Use that one pattern everywhere a card has its own save.

**X2 Form field widths.** Single-column forms stretch every field to the full card:
- 1116px: Email (all four fields, including 552px port fields that hold 3 digits), Meta Ads, Conversões (all 10 fields), the Atendimento textareas.
- 796px: Canal oficial.

Sibling screens cap their fields:
- Atendimento "Nome da IA": 384px.
- Assistente externo: 421px.
- Telefonia: 500, 314 and 128px.
- Metas select: 256px.
- Etiquetas search: 384px.

Fix:
- Wrap the fields of single-column forms in `max-w-xl` (576px).
- Make port and short-number fields `sm:w-28`.
- Leave textareas at `max-w-3xl`.

**X3 Selects are taller and larger than inputs.** Both select components render at 40px tall with 15px text, while `Input` renders at 36px with 14px. They sit next to 36px inputs on the same form (Email "Provedor", Metas "Mês").
- `components/settings/SeletorNativo.tsx:21-22` (`h-10 … md:text-[15px]`). Fix: add `lg:h-9`, and change `md:text-[15px]` → `md:text-sm`, which matches `components/ui/input.tsx:20,38`.
- `components/settings/SeletorDeMes.tsx:63-64` (`lg:h-10`, `md:text-[15px]`). Fix: `lg:h-10` → `lg:h-9`, and `md:text-[15px]` → `md:text-sm`.
- SeletorDeMes is also a grey pill (`rounded-full bg-surface-elevated border-0`), while every other select in Ajustes is a white bordered rectangle (opinion: align it to SeletorNativo).

**X4 Section headers come in five styles.** The standard is an 18/700 title inside the card at x=280 (`ds-titulo-de-cartao`). The departures:
- **Title outside any card, at x=260:** Recuperação "Passos", Atendimento "Responsáveis por número" (`atendimento/_channels-form.tsx:53`), Conversões "Quem chegou pelo site" (`conversoes/page.tsx:591`, with `px-1`, so x=264).
- **A 48px icon tile pushes the title to x=344:** Instagram (`instagram/_client.tsx:175`), Chat do site.
- **No title at all:**
  - the Conversões Meta card (`conversoes/_form.tsx:101`): its first line is the field label "Identificador do destino de conversões", and nothing says "Meta";
  - the Etiquetas table card;
  - the last two Atendimento cards, which open with a 14/500 row label (`_telefoneDeFichaVazia.tsx:68`, `_clientePelaVenda.tsx:80`).
- **Small title:** Cobrança "Seu plano" is 14/600 (`components/cobranca/PainelDaAssinatura.tsx:27`, `text-sm font-semibold`).
- **Own header row:** Configuração guiada has a "‹ Todos os ajustes" link and an 18/700 h2 above the columns (`configuracao-guiada/page.tsx:59-69`). The first card starts at y=182, against y=172 on every other screen.

**X5 Card padding.** The standard is `p-4 sm:p-5` (20px). Departures:
- `p-6` (24px): Cobrança (`PainelDaAssinatura.tsx:26`) and the Conversões Google Ads card (`conversoes/_formGoogle.tsx:121`). The Google Ads title sits at x=284 under cards whose titles are at x=280.

Fix: `p-6` → `p-4 sm:p-5` in both.

**X6 Description line length.** Card descriptions at 12–13px run the full card width, about 1,050–1,110px. That is around 170–190 characters per line on:
- Automações;
- the Atendimento radios and switches;
- Meta Ads;
- Email;
- the Conversões Meta card.

Neighbouring cards on the same screens already cap at `max-w-2xl`: Conversões "Enviar vendas pelo canal" and "LeadSubmitted", and the last two Atendimento cards. The two lengths side by side look like a mistake.

Fix: one cap, `max-w-3xl`, on every card description. Put it in a shared class next to `ds-titulo-de-cartao`.

---

## ajuste-metas (desk)

1. **"Vendas ganhas no mês" and "Agendas marcadas por dia útil" fields:** they are 80px tall with a 36/300 number. The agendas field is empty, so it shows as a blank 530×80 box with no placeholder, which reads like a textarea. Source: `metas/_form.tsx:30` (`CLASSE_DO_NUMERO_DA_META = "ds-numero-grande h-20 lg:h-20"`). Fix: `lg:h-14` with `ds-numero-medio` (24px), plus `placeholder="0"` on the agendas field (`_form-agendas.tsx:81`).
2. **"Mês" select:** 40px and 15px next to the 36px controls. See X3.
3. **The two cards end at different heights** (474 vs 295). The right card's save sits at y=411 and the left one's at y=513. This is fine as a grid, but the footnote under a separator in the left card ("Nesta primeira versão…") is a third text tier at 12px. (opinion: drop the separator and make it a plain `text-xs` line under the button.)

## ajuste-etiquetas (desk)

1. **Action column: 4 blue text buttons × 18 rows = 72 links in the same blue.** The eye has nowhere to rest, and "Excluir" looks exactly like "Cor". Source: `tags/_painel.tsx:373-384`. Fix:
   - keep "Renomear" visible and move Cor, Juntar and Excluir into a row "…" menu;
   - at minimum, give Excluir `md:[&>button:last-child]:text-destructive` and render the others as neutral ghost buttons, not accent links.
2. **Header "Ações" is left-aligned, but the buttons are right-aligned** (`md:justify-end`). The header starts at x=1106 and the first button at x=1126. Source: `_painel.tsx:332`. Fix: add `text-right` to that `<th>`.
3. **Amber badge "em uso, fora do vocabulário" repeats 11 times** and is the loudest thing on the page. The text is jargon. Source: `_painel.tsx:350`. Fix: use the neutral badge variant with a shorter label, e.g. "fora da lista", and put the long explanation in a `title`/tooltip.
4. **Column "Regras de agente":** its zeros are grey (`text-muted-foreground`, `_painel.tsx:365`), while the zeros in Contatos, Negócios and Conversas are black. Fix: use the same colour in every numeric column, either all muted when 0 or none.
5. **Breadcrumb "Empresa › Tags":** "Tags" is English, and the screen itself says "Buscar etiquetas" and "18 etiquetas". Source: `lib/navigation/catalogo.ts:1160` (`label: "Tags"`). Fix: `"Etiquetas"`.

## ajuste-modelos-de-mensagem (desk, lands on Conversas › Conexões › API Oficial › Modelos da Meta)

1. **Channel list rows are 15px text and 40px tall; group headings are 16/600** (scale: 14px body, 36px rows). Source: `components/connections/ListaDeCanais.tsx:227` (`text-[15px] … lg:text-[15px]`), `:130` (`lg:text-base`), and `:144`, `:210`, `:219` (`lg:min-h-10`). Fix:
   - `lg:text-[15px]` → `lg:text-sm`;
   - `lg:text-base` → `lg:text-[13px]` (a group label is secondary);
   - `lg:min-h-10` → `lg:min-h-9`.
2. **Empty state "Canal oficial não conectado" leaves no way forward.** It says "Conecte o canal oficial em Conexões, na linha API Oficial (Meta)", but the user is already on that row. There is no button; the only path is the small "Conexão" segment at the top right. Source: `components/connections/TemplatesClient.tsx:264-268`. Fix: add `<Button variant="secondary" onClick={() => irPara("oficial","conexao")}>Conectar o canal oficial</Button>`, and change the sentence to "Conecte o canal na aba Conexão para começar a sincronizar."
3. **"Conectar canal" appears twice:** a blue button in the header, and an outlined 272px button at the bottom of the list. Two actions with the same label compete. Source: `components/connections/MolduraDeConexoes.tsx` (actions) and `ListaDeCanais.tsx`. Fix: keep the header one and turn the list one into a quiet text link, or remove it.
4. **Segmented control "Conexão / Modelos da Meta":** 30px tall, against 32px in the scale. Source: `components/ui/tabs.tsx:66` (`lg:min-h-[30px]`). Fix: `lg:min-h-8`.

## ajuste-central-de-ajuda (desk)

1. **Two empty states side by side say contradictory things.** On the left: "Nenhum artigo ainda." On the right: "Escolha um artigo na lista ou crie um novo.", but the list is empty, so there is nothing to choose. Both cards carry the same document icon. Source: `central-de-ajuda/_client.tsx:100` and around `:220`. Fix: when there are no articles, render a single full-width card with "Nenhum artigo ainda" + subcopy + secondary "Novo artigo", and hide the editor column.
2. **"Ver a página pública" floats outside the card** at x=264 (`px-1`), not aligned to the card edge at x=260. Source: `_client.tsx:126`. Fix: remove `px-1`, or move the link into the list card's footer.

## ajuste-atendimento (desk)

1. **The five save buttons float between cards, outside the cards they save.** This breaks X1. "Salvar" sits 16px above the unrelated heading "Responsáveis por número", so it reads as belonging to the next section. Source: `atendimento/_form.tsx:371` and the matching blocks in `_assinatura-form.tsx:105`, `_horario-form.tsx:154`, `_csat-form.tsx:80` and `_macros-form.tsx:131`. Fix: move each one inside the last `<Card>` of its form, right-aligned behind a `border-t pt-4` divider.
2. **52px holes after "Responsáveis por número"** (card bottom y=1764, next card y=1816; every other gap is 16px). The cause is an empty `<p role="status" className="min-h-5">`. Source: `_channels-form.tsx:141`. Fix: render the `<p>` only when `feedback` is set, or make it `sr-only` and show the feedback inline.
3. **"Responsáveis por número" title sits outside a card at x=260** (X4). Its empty state is a 226px card with one sentence. Fix: put the title and description inside the card, as on the other 12 sections.
4. **"Quem recebe o cliente novo" flow pills (Cliente novo → Fila aberta → Quem assumir primeiro):** they are 44px tall on desktop, as tall as touch targets, and they look like buttons although they are display-only. Source: `_caminho.tsx:38` (`min-h-11`). Fix: `min-h-11 lg:min-h-8`.
5. **"Macros das conversas" has a disabled "Salvar macros" button under a card whose only content is "Nova macro".** The button can never be used in this state. Source: `_macros-form.tsx:131`. Fix: render the save only when there is at least one macro or one change.
6. **Shouting caps in descriptions:** "SEM número", "negócio GANHO", "card NOVO". There is also a raw code, "(E.164)". Source: `_telefoneDeFichaVazia.tsx:75`, `_clientePelaVenda.tsx:87` and `:116`. Fix: write them in lower case (emphasis, if needed, with `<strong>`), and drop "(E.164)" or say "com +55 na frente".
7. **"Salvar janela" is a 32px/13px small button inline with a 36px field**, unlike every other save. Source: `_clientePelaVenda.tsx:128`. Fix: give it the default size, or fold it into X1.
8. **"Responder pelo Inbox"** (and "continua normal na Inbox" on Etiquetas). The area is called "Conversas" everywhere in the menu. See the Instagram finding 1.

## ajuste-automacoes (desk)

1. **The only description runs at 12px across about 1,050px** ("Com o interruptor desligado, nenhuma regra…"), roughly 180 characters per line. See X6. Source: `automacoes/_interruptor.tsx:70` (`text-xs`). Fix: add `max-w-3xl`. Otherwise no defect.

## ajuste-recuperacao (desk)

1. **22 near-identical step cards (Dia 30 … Dia 360) in a 4-column grid, five rows deep.** Every card repeats the same 3-line preview, "Oi, {nome}! Faz um tempo que conversamos…". This is the densest wall in the group, and nothing differs between cards except the day. Source: `recuperacao/_form.tsx:311` (grid), `:330` (card), `:446` (`line-clamp-3 min-h-[3.75rem]`). Fix:
   - render the steps as a compact list inside one card: one row per step with "Dia 30", the channel badge, a 1-line preview (`line-clamp-1`) and "Editar";
   - at the least, use `line-clamp-1`, drop `min-h-[3.75rem]`, and go to `lg:grid-cols-6`.
2. **52px hole between "Remetente do e-mail" and "Por qual canal cada cliente recebe"** (y=1638 → 1690). The cause is an empty `aria-live` row. Source: `_form.tsx:565` (`flex min-h-5 …`). Fix: render it only when it has content.
3. **Header "Salvar recuperação" is disabled at first paint with no hint** of what enables it. Source: `_form.tsx:266`. Fix: show "Nada mudou" or "Há mudanças não salvas" next to it, as Atendimento does with `sujo`, or keep it enabled.
4. **"Passos" title is outside a card at x=260** (X4). This is acceptable as the header of a grid. If it moves into a card per finding 1, the problem goes away.

## ajuste-email (desk)

1. **"Testar e conectar" is disabled with no explanation.** The three required fields are empty. Conversões shows "Preencha o identificador e o token para poder salvar." in the same spot. Source: `email/_client.tsx:234-241`. Fix: add `<span className="text-xs text-muted-foreground">Preencha o endereço, o nome e a senha de app.</span>` when disabled.
2. **Fields are 1116px wide; the IMAP and SMTP port fields are 552px for 3 digits.** See X2. Source: `_client.tsx:225` (`grid gap-3 sm:grid-cols-2`). Fix: put `max-w-xl` on the form fields, and give the port fields `sm:w-28` in a `grid-cols-[1fr_7rem]` row.
3. **"Provedor" select is 40px/15px next to 36px/14px inputs.** See X3.
4. **Info callout styles differ across siblings:** Email uses grey `bg-surface-elevated` (`:184`), Meta Ads uses a blue `bg-info-bg` with an icon (`meta-ads/page.tsx:77`), Conversões uses a white card with a blue icon, and Conexões uses a blue-grey banner. Fix: use one callout component; `bg-info-bg` with the icon is the most common.

## ajuste-instagram (desk)

1. **Leftover English "Inbox":** "viram conversa na Inbox, e a resposta sai pela Inbox". The area is "Conversas". The same word appears in:
   - Chat do site ("chega na Inbox");
   - Etiquetas;
   - Atendimento;
   - the 403/404 pages ("Voltar pra Inbox", `app/403/page.tsx:34`, `app/not-found.tsx:34`).

   Source: `instagram/_client.tsx:182` and `:218`. Fix: "Inbox" → "Conversas", and "Voltar pra Inbox" → "Voltar para Conversas".
2. **The icon-led header puts the title at x=344, unlike the other Ajustes cards** (X4). (opinion: drop the 48px tile, or shrink it to `size-9` inline with the title.)

## ajuste-chat-do-site (desk)

1. **The card title is a full sentence with a period:** "O chat do site ainda não foi criado nesta empresa." Card titles elsewhere have no period. Source: `chat-do-site/_client.tsx:77`. Fix: title "Chat do site", with the sentence in the description.
2. **"Inbox" in the description.** See the Instagram finding 1.
3. **Same icon-led header as Instagram** (X4).

## ajuste-canal-oficial (desk, lands on Conversas › Conexões › API Oficial › Conexão)

1. **"Validar e conectar" is a 796px full-width primary button**, the only full-width save in the group (X1). Source: `components/connections/CanalOficialClient.tsx:299`. Fix: add `className="self-start"`, or right-align it in a `flex justify-end` footer.
2. **Fields are 796px wide for 16-digit IDs** (X2). Fix: `max-w-xl`.
3. **List rows at 15px/40px, headings at 16px, segmented control at 30px:** the same as Modelos de mensagem findings 1 and 4.
4. **The placeholders look like real data:** "1103328999528818", "2434045433735175", in grey. (opinion: "Ex.: 1103…" or a hint line instead.)

## ajuste-meta-ads (desk)

1. **Fields are 1116px wide** (X2). Fix: `max-w-xl`.
2. **The title row is 2px lower than on sibling screens** (y=194 vs 192). The "Não conectada" badge makes the row `items-center` and taller. Minor. Fix: `items-baseline` on the title row.
3. **Save sits in the header**, while Conversões, the sibling Meta form, saves inside the card (X1).

## ajuste-conversoes (desk)

1. **The main Meta card has no title.** The page's first card opens with the label "Identificador do destino de conversões"; nothing names the platform, while the cards below are titled "Google Ads" and "TikTok". Source: `conversoes/_form.tsx:101-104`. Fix: add `<h3 className="ds-titulo-de-cartao">Meta (API de Conversões)</h3>` with a 13px description as the first child.
2. **Google Ads card padding is `p-6`; the titles above and below are at x=280, and this one is at x=284** (X5). Source: `_formGoogle.tsx:121`. Fix: `p-4 sm:p-5`.
3. **Raw codes on screen:**
   - "Enviar LeadSubmitted por clique CTWA à Meta" (`_leadSubmittedCausal.tsx:46`) and "LeadSubmitted por clique CTWA" (`_historicoCliques.tsx:16`);
   - the environment variable names "GOOGLE_ADS_OAUTH_CLIENT_ID e GOOGLE_ADS_OAUTH_CLIENT_SECRET", shown to the org admin (`_formGoogle.tsx:139-141`).

   Fix: "Avisar a Meta quando o clique no anúncio vira mensagem", and "Quem instalou o sistema precisa configurar as credenciais do Google Ads" (keep the variable names behind a "Para quem cuida do servidor" `<details>`, as Telefonia does).
4. **Loose content outside cards, at a mixed left edge:**
   - the note "Aceite da API não confirma atribuição…" (`page.tsx:478`, `px-1`, x=264);
   - the "Quem chegou pelo site" title and description (`page.tsx:591-592`, `px-1`);
   - the bullet list at the end of the page (`page.tsx:652`, `pl-6`).

   Fix: move each into the card it explains, and drop `px-1`.
5. **The page is 4,206px tall and contains two near-identical "Endereço de captura" forms** (Google, and the one without a script). (opinion: the existing sub-tab "Links rastreáveis" is the natural home for the site-capture block; this tab would then hold only platform connections.)
6. **"Salvar conexão" and "Salvar endereço de captura" sit bottom-left inside their cards**, while Metas and Telefonia save bottom-right (X1).

## ajuste-cobranca (desk)

1. **"Seu plano" title is 14/600, and the card padding is 24px.** Every other card title is 18/700 with 20px padding (X4, X5). Source: `components/cobranca/PainelDaAssinatura.tsx:26-27`. Fix: `p-6` → `p-4 sm:p-5`, and `text-sm font-semibold` → `ds-titulo-de-cartao`.

## ajuste-recursos (desk)

1. **The left column ends at y=755; the right column runs to y=1991.** That leaves about 1,240px of empty grey under "Módulos desta instalação", and "Em cada agente" only starts below both. Source: `recursos/page.tsx:97` (`grid items-start gap-4 lg:grid-cols-2`), `:152`, `:169`. Fix:
   - make "Da sua empresa" full width with its list in two columns (`lg:grid lg:grid-cols-2 lg:gap-x-8`, the same as "Em cada agente" at `:179`), and stack the cards in one column;
   - or put "Módulos" and "Em cada agente" together in the left column.
2. **Nearly every description is cut with "…" in a 1-line truncate**, on the screen whose whole purpose is to explain each feature: "O agente consulta o banco de dados de outro sistema da empresa, como um ER…". Source: `recursos/_components/LinhaDeRecurso.tsx:65` (`truncate`). Fix: `truncate` → `line-clamp-2`.
3. **Row titles wrap ("Avisar a equipe quando o negócio entra na etapa") while descriptions truncate**, so row heights jump (63 vs 74px). Finding 2 evens this out.
4. **Rows without "Ajustar"** ("Proposta comercial da empresa", "Roteiro que não recomeça") push their status badge to the far right edge, out of the badge column. Fix: reserve the button width (`w-[68px]` placeholder) so the badges line up.

## ajuste-chaves-de-api (desk)

1. **The empty card is 226px tall for one sentence**, and the footnote "O token aparece uma vez só, na criação." floats outside the card at x=264. Source: `api-tokens/_components/ApiTokensClient.tsx:185-191` and `:223` (`px-1`). Fix: move the footnote into the empty state's subcopy, or into the card footer, and drop `px-1`. If the shared `EmptyState` keeps `py-16`, change it to `py-10` (`components/empty/EmptyState.tsx`).
2. **Screen-reader `<h2>` "API Tokens" is in English** (`api-tokens/page.tsx:19`). Fix: "Chaves de API" / "API".
3. (opinion) **"Criar token" appears twice on an almost empty page:** blue in the header and grey in the card. The comment at `:182` says this is deliberate; one of them could go.

## ajuste-configuracao-guiada (desk)

1. **Checklist rows are 44px tall on desktop** (touch size). Ten of them make the left card 693px. Source: `configuracao-guiada/page.tsx:124` (`min-h-11`). Fix: add `lg:min-h-9 lg:py-1.5`.
2. **The progress is drawn three times:** the ring "5 de 10", the 10-row checklist, and the 10-dot stepper above the right card (`:176-177`, `size-8` circles). The stepper repeats the checklist, and its order is the only link between the two. Fix: drop the stepper; the "Próximo passo" card already names the step.
3. **The header differs from every other Ajustes screen** (X4): the back link and an 18/700 h2 replace the breadcrumb, and the cards start at y=182 instead of 172. The top tab highlights "Todos". Source: `page.tsx:59-69`. Fix: use the casca breadcrumb ("Todos › Configuração guiada") like the others.
4. **Footnote says "em Configurações › Assistente externo (MCP)"**, but the area is called "Ajustes". Source: `page.tsx:218` and `lib/i18n/dois-mcps.ts:13`. Fix: "em Ajustes › Avançado › Assistente externo".

## ajuste-assistente-externo (desk)

1. **The URL box is 40px tall and the "Copiar" button next to it is 36px** (y 247–287 vs 249–285), so the row's edges don't line up. Source: `assistente-externo/_cliente.tsx:70` (`px-3 py-2.5 text-sm`). Fix: `py-2.5` → `py-2`, or `h-9 flex items-center`.

Otherwise no defect.

## ajuste-telefonia (desk)

1. **"Salvar horário" saves the whole "Ligação feita pela IA" card:** days, hours, pause, per-contact limit, cool-off days and the recovery switch. The label says less than the button does. Source: `voip-trunk/_horario-da-ia.tsx:254`. Fix: "Salvar".
2. **The number fields shrink when their label wraps.** "Dias sem ligar depois de 'não tem interesse'" wraps to 2 lines, and its field is 109px while the others are 112px, with the left edges at 1284 vs 1287. Source: `_horario-da-ia.tsx:203`, `:217`, `:231` (`sm:w-28`). Fix: add `shrink-0` to the three inputs.
3. **The day chips wrap, leaving "Dom" alone on a second line.** Source: `_horario-da-ia.tsx:135` (`flex flex-wrap gap-1.5`). Fix: put the "Dias" label above the chips instead of beside it (it is beside it via `LINHA`), or use `gap-1` with `px-2.5` chips so all 7 fit in about 360px.
4. **The left card ends at y=613 next to a right card that ends at y=1103.** (opinion: acceptable for a 3:2 form grid.)

---

## Notes that are not defects

- The time fields show "08:30 AM" in the captures (Atendimento, Telefonia). That is the native `<input type="time">` following the capture browser's locale; a pt-BR Chrome shows 24h. Nothing to change in code.
- The demo tag names mix capitalisation ("Alto valor" vs "devolução"). That is seed data, not UI.
- The detail card in Conexões stretches to the list height on purpose (`MolduraDeConexoes.tsx:64-66`). On "Modelos da Meta" that leaves about 450px of empty white (opinion: `lg:items-start` would trade that for grey).

---

## Top 10 for this group (most breathing room gained first)

1. **Atendimento and Recuperação: delete the 52px holes and bring the saves inside their cards.**
   - Render the status `<p>`/`<div>` only when it has text: `atendimento/_channels-form.tsx:141`, `recuperacao/_form.tsx:565`.
   - Move the five Atendimento saves into a right-aligned `border-t pt-4` footer of their own card (X1).
2. **Recursos: remove the ~1,240px empty left column and stop truncating.**
   - Make "Da sua empresa" full width with a 2-column list: `recursos/page.tsx:97/152`.
   - `truncate` → `line-clamp-2`: `LinhaDeRecurso.tsx:65`.
3. **Recuperação: turn 22 identical step cards into a compact list** with 1-line previews (`recuperacao/_form.tsx:311/330/446`).
4. **One width for forms (X2):** `max-w-xl` on the fields in Email, Meta Ads, Conversões and Canal oficial; `sm:w-28` on ports and short numbers.
5. **Selects to the 36px/14px scale (X3):** `SeletorNativo.tsx:21-22` and `SeletorDeMes.tsx` (`lg:h-9`, `md:text-sm`).
6. **Etiquetas: 72 blue links down to one visible action per row** plus a "…" menu; Excluir in red; "Ações" header right-aligned (`tags/_painel.tsx:332/373`).
7. **Conexões list (shared by Modelos de mensagem and Canal oficial):** rows to 14px/36px and headings to 13px (`ListaDeCanais.tsx:130/144/210/219/227`); "Validar e conectar" `self-start`.
8. **One measure for card descriptions (X6):** `max-w-3xl` everywhere, instead of the current mix of full-width and `max-w-2xl`.
9. **Conversões:**
   - give the Meta card a title (`_form.tsx:101`);
   - `p-6` → `p-4 sm:p-5` on Google Ads (`_formGoogle.tsx:121`);
   - move the loose `px-1` paragraphs and the "Quem chegou pelo site" header into cards (`page.tsx:478/591/652`).
10. **Configuração guiada:**
    - checklist rows `lg:min-h-9` (`page.tsx:124`);
    - drop the duplicate 10-dot stepper (`:176`);
    - use the standard breadcrumb header (`:59-69`).
