# UI/UX skills distilled for a CRM on Base E

Sources: taste (Leonxlnx taste-skill), emil-eng, emil-cheat, break-ui (emilkowalski), apple (apple-design), uupm (ui-ux-pro-max), fd (frontend-design). taste targets marketing sites, so only its component, motion and icon rules survived. web-design-guidelines only points to a remote file; not fetched, so it adds nothing.

## 1. Top 25 rules, by visual impact

1. One filled accent per view (the primary button); active states and chips use tints or ink; accent ≤3% of the screen otherwise (taste system, cards).
2. Every count, amount and time in `tabular-nums`, right-aligned in columns, never truncated (emil-cheat; break-ui; uupm).
3. Tracking -0.02em at ≥24px, 0 on body; leading ~1.1 titles, 1.45-1.5 body (apple §15; emil-cheat).
4. `:active` scale 0.97 (0.95-0.98), 100-160ms, shown on pointer-down (emil-eng; apple §1).
5. Menus and popovers enter from scale 0.95 + opacity 0, `transform-origin` at the trigger; never scale(0); modals centred (emil-eng; apple §7).
6. Tooltip 125-200ms, dropdown 150-250ms, sheet/modal 200-500ms; exit 60-70% of enter; ease-out `cubic-bezier(.23,1,.32,1)`, never ease-in (emil-eng; uupm).
7. Zero animation on 100+/day actions: ⌘K, keyboard tab switches, list arrow navigation (emil-eng).
8. Hover only under `(hover:hover) and (pointer:fine)`; rows tint background only, no lift or shadow; linked cards lift ≤2px, 180ms in/120ms out (emil-eng; taste motion).
9. No scroll reveals or staggered fade-ins on dashboards, lists, kanban; stagger 30-80ms only for rare first-run entrances (taste motion; fd; emil-eng).
10. `min-width:0` on text columns; `flex-shrink:0` on avatar, badge, trailing "…"; badges `nowrap` (break-ui).
11. Names wrap (≤2 lines), previews `line-clamp-1/2`, emails and files middle-truncate, numbers/dates/money never; every ellipsis has a tooltip (break-ui; uupm).
12. Test lists with worst-case data: 40-char name, 60-char email, count = 1 (`Intl.PluralRules`), 0 items, 1,000 rows, virtualized above 50 (break-ui; uupm).
13. Relative time becomes an absolute date after 7 days (emil-cheat).
14. Skeleton for waits >300ms in the final geometry, CLS <0.1; never an empty chart axis (uupm).
15. Empty state: line icon, one sentence, the fixing action; errors give cause and fix, no apology (fd; uupm).
16. Glass only on floating chrome, never over glass; enters by animating blur and scale; opaque under `prefers-reduced-transparency` (apple §12).
17. Content scrolling under floating chrome gets a short blur/fade mask, not a 1px divider (apple §12).
18. Focus ring 2px accent, 2px offset, no transition, never under a sticky bar (taste system; uupm).
19. Hit targets ≥44x44px, ≥8px apart (uupm; taste).
20. Kanban drag and sheets: pointer capture, ~10px threshold, 1:1 with grab offset, dismiss at >0.11 px/ms, rubber-band edges, spring damping 1.0, response 0.3-0.4s (apple §2-9; emil-eng).
21. Animate only transform and opacity (colour on hover); never `transition: all` (emil-eng; taste).
22. Reduced motion keeps ≤200ms opacity/colour fades, drops movement (emil-eng; apple §14).
23. One icon set, one stroke, sizes 16/20/24 as tokens; no emoji; no filled and outline mixed at one level (uupm).
24. 4/8 spacing; one height per card row; no box in a box in a card (taste; uupm).
25. Reading text ≤65ch: AI summary, notes, chat bubbles (emil-cheat; taste).

## 2. Anti-patterns that look dated or AI-generic

- Identical rounded cards, one radius, the same soft grey shadow under each (fd).
- Tracked ALL-CAPS eyebrows; one coloured or italic word in a heading (fd; taste).
- "A · B · C" meta strings, "→" appended to links, monospace small labels (fd).
- 01/02/03 markers on content that is not a sequence (fd).
- Fade-and-slide-up on every card or section (fd; taste).
- Accent on every chip; a row of green dots; card > tinted panel > white card (taste cards).
- Squished avatars, "1 members", "340 days ago", jittering numbers (break-ui; emil-cheat).
- ease-in dropdowns, scale(0) pop-ins (emil-eng).
- Violet, neon, decorative gradient washes (taste; fd).

## 3. Conflicts with DESIGN.md (DESIGN.md holds until the owner decides)

1. §3/§4.8 SF Pro + Inter vs taste layout §5 "never Inter or the system look" and fd. §6 already settled this for deslop.
2. §4.8/§25 weights 700 and 600 vs taste layout §5 "never 700 or 800; text 400 and 500 only".
3. §4.8 desktop body 15px, badge 12px vs taste system "reading text 16px+, nothing under 13px".
4. §4.6/§9 card = shadow, no border vs taste cards "no blurred shadow at rest, 1px border at 8-14%"; fd's generic-card tell is a live risk here.
5. §4.7/§7 glass sidebar, search and pill bar vs taste nav "no blur, transparency or floating pill". apple §12 backs DESIGN.md.
6. §28 coloured glow `ds-pilula-ativa` contradicts §4.6, and a view can show three filled blues (nav pill, "+ Criar", primary) against taste's one-accent rule.
7. §4.10 `--ease-spring` overshoots vs taste "no overshoot" and apple "damping 1.0 default"; apple allows it only after a flick, as §4.10 says. Keep it off menus.
8. §25 40px desktop buttons vs taste 44px and §4.11's own 44px minimum: confirm `ds-alvo-44` on each.
9. §9/§11 Phosphor-only fence vs taste icons "real brand logos in their colours" (WhatsApp, Google Agenda, Stripe, Asaas).
10. §27 step chip "N de M · passo" uses fd's middle-dot tell. Minor.

## 4. Mechanical checklist (yes/no)

1. Every numeric text node computes `tabular-nums`?
2. Outside the shell, ≤1 element per view with background `--color-accent`?
3. Text ≥24px has `letter-spacing` ≤ -0.01em; body 0?
4. Every button scales to 0.95-0.98 on `:active`?
5. Every popover has `transform-origin` ≠ 50% 50% and starts at scale ≥0.9?
6. No `transition-property: all`; nothing transitions width, height, margin, padding?
7. Every transition ≤300ms, except sheet, drawer, modal, toast (≤500ms)?
8. Hover rules inside `(hover:hover) and (pointer:fine)`; rows change only background on hover?
9. Worst-case fixture at 320px and 200% zoom: avatars square, no badge wraps, no "…" outside its row?
10. Every ellipsis has a tooltip; no number, date or amount ellipsed?
11. No relative timestamp older than 7 days?
12. CLS <0.1 on list and kanban screens; skeleton rows within 8px of final rows?
13. Every control has a 44x44px hit area, 8px from its neighbour?
14. Focus ring appears with no transition, never covered by a fixed element?
15. No `backdrop-filter` over another; all glass opaque under `prefers-reduced-transparency`?
