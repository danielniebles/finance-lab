---
name: Finance Lab
description: Personal finance instrument panel — dark-first, data-dense, single-user desktop tool
colors:
  deep-slate: "oklch(0.11 0.012 250)"
  slate-surface: "oklch(0.155 0.01 250)"
  slate-raised: "oklch(0.22 0.01 250)"
  slate-border: "oklch(0.28 0.01 250)"
  signal-teal: "oklch(0.72 0.18 155)"
  on-teal: "oklch(0.10 0.01 155)"
  high-contrast: "oklch(0.92 0.006 250)"
  medium-contrast: "oklch(0.65 0.01 250)"
  alert-red: "oklch(0.68 0.22 25)"
  success-green: "oklch(0.762 0.157 164)"
  caution-amber: "oklch(0.80 0.15 80)"
  chart-blue: "oklch(0.62 0.18 250)"
  chart-yellow: "oklch(0.78 0.18 80)"
  chart-purple: "oklch(0.68 0.18 300)"
typography:
  display:
    fontFamily: "Sora, ui-sans-serif, system-ui, sans-serif"
    fontSize: "1.5rem"
    fontWeight: 600
    lineHeight: 1.2
    letterSpacing: "-0.01em"
  headline:
    fontFamily: "Sora, ui-sans-serif, system-ui, sans-serif"
    fontSize: "1rem"
    fontWeight: 500
    lineHeight: 1.4
  label:
    fontFamily: "Sora, ui-sans-serif, system-ui, sans-serif"
    fontSize: "0.75rem"
    fontWeight: 600
    lineHeight: 1
    letterSpacing: "0.06em"
  body:
    fontFamily: "DM Sans, ui-sans-serif, system-ui, sans-serif"
    fontSize: "0.875rem"
    fontWeight: 400
    lineHeight: 1.5
  mono:
    fontFamily: "JetBrains Mono, ui-monospace, monospace"
    fontSize: "0.875rem"
    fontWeight: 600
    lineHeight: 1.4
rounded:
  sm: "6px"
  md: "8px"
  lg: "10px"
  xl: "14px"
  "2xl": "18px"
spacing:
  xs: "6px"
  sm: "12px"
  md: "16px"
  lg: "24px"
  xl: "32px"
components:
  button-primary:
    backgroundColor: "{colors.signal-teal}"
    textColor: "{colors.on-teal}"
    rounded: "{rounded.lg}"
    height: "32px"
    padding: "0 10px"
  button-outline:
    backgroundColor: "transparent"
    textColor: "{colors.high-contrast}"
    rounded: "{rounded.lg}"
    height: "32px"
    padding: "0 10px"
  button-ghost:
    backgroundColor: "transparent"
    textColor: "{colors.high-contrast}"
    rounded: "{rounded.lg}"
    height: "32px"
  card:
    backgroundColor: "{colors.slate-surface}"
    textColor: "{colors.high-contrast}"
    rounded: "{rounded.xl}"
    padding: "16px"
  input:
    backgroundColor: "oklch(0.28 0.01 250 / 30%)"
    textColor: "{colors.high-contrast}"
    rounded: "{rounded.lg}"
    height: "32px"
    padding: "0 10px"
---

# Design System: Finance Lab

## 1. Overview

**Creative North Star: "The Instrument Panel"**

Finance Lab is a personal financial instrument. Like a well-calibrated dashboard on a piece of precision equipment, every element exists to communicate a reading. The UI does not decorate — it displays. Color signals status. Typography creates hierarchy. Space creates separation between readings. The user is an engineer running diagnostics on their own financial health, not a consumer being sold a feeling.

The system is dark by default because instruments live in dark rooms: screens at night, monitors under focused desk lights, two-in-the-morning check-ins. High contrast is not optional — it is the point. The background is deep and blue-tinted so that Signal Teal (the confirmation green) reads cleanly against it. Reds and ambers carry their full semantic weight.

This design explicitly rejects the language of consumer fintech: no loud gradient hero cards (a subtle, theme-controlled glow is allowed — see §7), no animated confetti on savings milestones, no "Excellent! 🎉" microcopy. It equally rejects generic SaaS dashboards — no navy-and-gold "professional finance" clichés, no frosted glass panels, no identical 3-column icon grids. It is private infrastructure, built for one user who knows exactly what they're looking at.

**Key Characteristics:**
- Dark-first, high-contrast; light mode exists but is secondary
- Data density is a feature, not a flaw
- Numbers always in JetBrains Mono; prose always in DM Sans; structure always in Sora
- Color is reserved for status: green = positive, red = negative/danger, amber = caution, teal = interactive
- No shadows; elevation through tonal layering only

---

## 2. Colors: The Signal Palette

A minimal status-driven palette. Deep Slate provides the canvas; Signal Teal is the sole interactive accent; three semantic colors (success, destructive, warning) carry financial meaning. All neutrals carry a faint hue (chroma 0.006–0.012) at hue 250 (blue-gray) to keep the dark surfaces from feeling dead.

### Primary
- **Signal Teal** (`oklch(0.72 0.18 155)`): The interactive accent. Used on primary buttons, active nav items, focus rings, progress fills, and links. Never used decoratively. Its relative scarcity is what makes it readable as "actionable."

### Secondary
- **Success Green** (`oklch(0.762 0.157 164)`): Income values, positive savings rates, "OK" category severity, paid installments. Slightly warmer hue than Signal Teal so the two never compete.
- **Alert Red** (`oklch(0.68 0.22 25)`): Overspent categories, destructive actions, error states, negative financial indicators. High chroma; commands attention.
- **Caution Amber** (`oklch(0.80 0.15 80)`): Issue-level category severity, warnings, medium-severity alerts. Never used for primary actions.

### Neutral
- **Deep Slate** (`oklch(0.11 0.012 250)`): Page background. The floor of the instrument panel.
- **Slate Surface** (`oklch(0.155 0.01 250)`): Card and popover background. One step up from the floor.
- **Slate Raised** (`oklch(0.22 0.01 250)`): Muted backgrounds, secondary surfaces, input fills. Two steps up.
- **Slate Border** (`oklch(0.28 0.01 250)`, 70% opacity): Borders and dividers. Subtle — structural, not decorative.
- **High Contrast** (`oklch(0.92 0.006 250)`): Primary text. Near-white with a whisper of blue to prevent harshness.
- **Medium Contrast** (`oklch(0.65 0.01 250)`): Secondary text, muted labels, metadata.
- **Sidebar** (`oklch(0.14 0.01 250)`): Slightly lifted from the page background, distinct enough to establish the app shell boundary without a visible border.

### Chart Colors
Five distinct hues for Recharts data visualization: Teal (chart-1), Blue (chart-2), Yellow-green (chart-3), Red (chart-4), Purple (chart-5). Never reuse semantic colors (success-green, alert-red) for chart series.

### Named Rules

**The Earned Color Rule.** Color signals meaning; it never decorates. If a teal element does not indicate interaction, a green element does not indicate success, or a red element does not indicate danger, it has no business being that color. Monochrome first, semantic color second.

**The One Accent Rule.** Signal Teal is the only interactive accent. It appears on at most 15% of any given screen. Its rarity makes it legible as "this is what you click." More than one teal element per section needs justification.

---

## 3. Typography

**Display/Heading Font:** Sora (with ui-sans-serif fallback)
**Body Font:** DM Sans (with ui-sans-serif fallback)
**Mono/Data Font:** JetBrains Mono (with ui-monospace fallback)

**Character:** Sora provides geometric precision in headings without feeling cold — its rounded terminals add just enough humanity. DM Sans is neutral and highly legible at small sizes. JetBrains Mono is the workhorse: every peso amount, every percentage, every installment count lives in mono. The triple-font system is a doctrine, not a convenience; it creates an immediate visual grammar where the user knows from type alone whether they're reading a label, a value, or an explanation.

### Hierarchy

- **Display** (Sora, 600, 1.5rem / 24px, lh 1.2, ls -0.01em): Page titles (`h1`). One per page. "Installments", "Expenses", "Overview."
- **Headline** (Sora, 500, 1rem / 16px, lh 1.4): Card titles, dialog titles, collapsible section headers. More than one per page.
- **Section Label** (Sora, 600, 0.75rem / 12px, UPPERCASE, ls 0.06em, `text-muted-foreground`): The `h2` pattern used throughout — "CREDIT CARDS", "DUE THIS MONTH", "ACCOUNTS." All uppercase, all Sora, all muted. Never sentence case.
- **Body** (DM Sans, 400, 0.875rem / 14px, lh 1.5): Prose content, form labels, notes, general UI text. The default scale.
- **Caption** (DM Sans, 400, 0.75rem / 12px, `text-muted-foreground`): Metadata, secondary information, "3 installments", dates under amounts.
- **Data** (JetBrains Mono, 600, variable size, lh 1.4): Every monetary amount, every percentage, every count that is a financial figure. Size scales with importance: `text-xl` (20px) for KPI hero numbers, `text-lg` (18px) for large amounts, `text-sm` (14px) for inline values.

### Named Rules

**The Mono Rule.** Every number that represents money, a rate, or a financial count is JetBrains Mono. No exceptions. DM Sans for financial numbers is a bug, not a style choice.

**The Label Rule.** Section headings (`h2` level and below) are always Sora, uppercase, 0.75rem, with muted foreground color. They establish hierarchy without competing with the data below them.

---

## 4. Elevation

Finance Lab uses tonal layering exclusively. No shadows at rest. Depth is communicated by background lightness stepping up: Deep Slate (page) → Slate Surface (card) → Slate Raised (muted/secondary fills) → popover/dropdown (same as card, but floated). The four tones are the full vocabulary.

Floating elements (tooltips, dropdowns, dialogs) use the same Slate Surface background but sit in a stacking context above the page. There is no ambient shadow to suggest lift — the floating element is simply present, which is enough.

Cards use `ring-1 ring-foreground/10` (a 10%-opacity foreground ring) rather than a border or shadow. This creates a defined edge that reads as a contained surface without adding visual weight. The ring is structural, not decorative.

### Named Rules

**The Flat-by-Default Rule.** Surfaces are flat at rest, always. If you reach for `box-shadow`, stop and ask whether tonal lift (a lighter background) achieves the same goal. Shadows are forbidden except on `<dialog>` overlays where stacking context demands it.

**The Four Floors Rule.** There are exactly four surface levels: page background, card, raised surface, popover. No improvised levels. New components must map to one of these four.

---

## 5. Components

### Buttons

Compact and functional. The default size (h-8, 32px) is the workhorse. No visual weight at rest beyond fill; all feedback is on interaction.

- **Shape:** Gently rounded (10px / `rounded-lg`); `rounded-md` (8px) at `sm` and `xs` sizes.
- **Primary:** Signal Teal fill (`oklch(0.72 0.18 155)`) with dark teal text (`oklch(0.10 0.01 155)`). Hover: darkens to `oklch(0.68 0.18 155)`. Active: `translate-y-px` (1px press).
- **Outline:** Transparent background, `border-border`, foreground text. Hover: fills with Slate Raised. The workhorse secondary action.
- **Ghost:** No border, no background. Hover: Slate Raised at 50% opacity. Used for icon buttons and low-priority inline actions.
- **Destructive:** Faint `alert-red/10` fill with `alert-red` text. On hover: `alert-red/20`. Never a solid red fill — alerts are warnings, not declarations.
- **Focus:** `ring-3` (3px) in Signal Teal at 50% opacity. Visible, not garish.

### Cards / Containers

The primary layout primitive for any grouped piece of information.

- **Corner Style:** Gently rounded (14px / `rounded-xl`) — slightly more generous than buttons.
- **Background:** Slate Surface (`oklch(0.155 0.01 250)`).
- **Shadow Strategy:** None. A `ring-1 ring-foreground/10` defines the edge. See Elevation.
- **Internal Padding:** 16px (`p-4`), 12px at `sm` size.
- **Footer:** Slate Raised background (`muted/50`), `border-t`, internal 16px padding. Used for actions or summary rows.

### Inputs / Fields

Understated. The field is there to receive input, not to announce itself.

- **Style:** Transparent background with a `border-input` stroke. In dark mode: `bg-input/30` (a faint Slate Raised tint). `rounded-lg` (10px). Height 32px.
- **Focus:** Border transitions to Signal Teal (`border-ring`). Ring 3px Signal Teal at 50% opacity.
- **Error:** Border and ring shift to `alert-red`. Ring is `alert-red/20`.
- **Disabled:** `pointer-events-none`, `opacity-50`, background fills to `input/80`.
- **Placeholder:** Medium Contrast (`muted-foreground`).

### Navigation (Sidebar)

Left-anchored collapsible sidebar. Sidebar background is Slate Sidebar (`oklch(0.14 0.01 250)`) — imperceptibly lighter than the page background, enough to establish the shell boundary without a divider line.

- **Nav items:** Icon + label, `text-sm`. Default: transparent, Medium Contrast text. Hover: Slate Raised at 50% opacity, foreground text. Active: Slate Raised, Signal Teal text — active state is color only, no indicator strip.
- **Section labels:** `text-xs uppercase tracking-wider text-muted-foreground` (Section Label scale). Grouped items sit under them.
- **Collapsible sub-items:** Indented, `text-xs`. Same hover/active pattern.
- **Icons are 20px open and collapsed** (the collapsed rail keeps them at 20px inside its 32px buttons). The footer's Light/Dark mode toggle is a nav item like the others, with a tooltip when collapsed.
- **Rail from lg (1024px) only.** Below lg the shell is the phone one on tablets too: no rail, the bottom nav and "+" button, and the sidebar opens as a sheet from "More" (`useIsMobile`, `MOBILE_BREAKPOINT = 1024`). Shell classes use `lg:`, never `md:`, so the CSS and the hook agree.

### StatCard (Signature Component)

The KPI summary card pattern used throughout every dashboard section: a labeled numeric reading.

- **Container:** `rounded-xl border bg-card px-5 py-4`
- **Label:** Section Label scale (Sora, 0.75rem, 600, UPPERCASE, `tracking-wider`, `text-muted-foreground`)
- **Value:** JetBrains Mono, `text-xl font-semibold`. Color role: `text-foreground` (neutral), `text-success` (positive metric), `text-destructive` (negative metric).
- **Sub-label (optional):** Caption scale, `text-muted-foreground`. One line only.

### Badge / Status Chip

Used for severity labels (OK / Issue / Critical / Unplanned), card tags ("Credit Card"), and status pills.

- **Shape:** `rounded-full px-2 py-0.5 text-xs font-medium`
- **Semantic colors:** `bg-success/10 text-success`, `bg-destructive/10 text-destructive`, `bg-warning/10 text-warning`, `bg-muted text-muted-foreground`.
- **Brand chips** (e.g. "Credit Card"): `bg-primary/10 text-primary`.

---

## 6. Do's and Don'ts

### Do:

- **Do** use JetBrains Mono for every monetary amount, percentage, and financial count — no exceptions.
- **Do** use Section Label scale (Sora, 0.75rem, 600, UPPERCASE, muted foreground) for all `h2`-level section headers.
- **Do** use `ring-1 ring-foreground/10` on cards instead of `box-shadow`.
- **Do** use semantic color correctly: Signal Teal for interactive elements, Success Green for positive values, Alert Red for negative/danger, Caution Amber for warnings.
- **Do** keep buttons at `h-8` (32px) by default; only go taller for primary CTAs that need emphasis.
- **Do** keep all neutrals at hue 250 (blue-gray) with low chroma (0.005–0.012). A warm gray or pure gray breaks the palette.
- **Do** derive balance, totals, and remaining amounts at query time — never display a stored computed value that could be stale.

### Don't:

- **Don't** use `box-shadow` on resting surfaces. Shadows are prohibited except on modal overlays.
- **Don't** use gradient text (`background-clip: text`). Financial data in gradient text is unreadable and decorative.
- **Don't** use `border-left` greater than 1px as a colored accent stripe. Rewrite with a full background tint, a leading icon, or nothing.
- **Don't** use decorative color. Signal Teal on a card title that is not interactive is a bug.
- **Don't** use DM Sans for numbers. This is the Mono Rule. A peso sign in DM Sans is wrong even if it "fits."
- **Don't** replicate Mint, YNAB, or consumer fintech aesthetics: no green-white-and-teal gradient heroes, no emoji in financial summaries, no confetti on positive milestones.
- **Don't** replicate generic SaaS dashboard patterns: no identical icon-heading-text card grids, no gradient accent cards, no hero metric template (big number + gradient swatch).
- **Don't** hard-code a gradient in a component. Decorative washes come only from the theme's `--surface-glow` via the `.surface-glow` class, so each theme decides (default light sets it to `none`).
- **Don't** add a fifth surface level. Deep Slate, Slate Surface, Slate Raised, Popover — that is the full elevation vocabulary.
- **Don't** use light-mode-only assumptions. The design is dark-first; any new component must read correctly in dark mode without adjustments.

---

## 7. Implementation: tokens, tones and `components/ds`

This section maps the rules above to code. Use it when building or migrating a screen.

**Mockups:** new screens are designed first on the canvas artifact **Finance Lab Home** (https://claude.ai/artifact/S5dE8QJ5YB8R6sV2oZEiHa), on the page for their topic, one titled row per design (desktop + phone boards) with a status note (rules in CLAUDE.md, "Building or changing a screen"), using the **Finance Lab** design-system artifact (https://claude.ai/artifact/MvomguAM8P5TJVb4mREE5V). Those artifacts are for mockups and don't auto-sync with `globals.css`; when they disagree, this file and the code win.

### Themes

Six theme blocks in `src/app/globals.css`, three families × light/dark: `:root, .light` / `.dark` (Default), `.signal` / `.dark.signal` (Signal), `.native` / `.dark.native` (Native, Apple-style). Both choices live in cookies (`theme`, `theme-family`) and are picked in **Settings › Appearance**; the root layout reads them on the server, so the first frame has the right classes and nothing flashes. `THEME_FAMILY` is only the family used before the cookie exists. Helpers: `lib/theme.ts` (parse, classes) and `components/theme/use-theme.ts` (`useTheme`, `setTheme`). ADR-077. **Every theme block defines every token** — `src/app/theme-tokens.test.ts` fails CI if one is missing (only `--radius` may be inherited from `:root`).

To add a token: define it in all six blocks, map it in `@theme inline` as `--color-<name>`, then use it as a Tailwind class (`bg-<name>`, `text-<name>`).

Fonts are tokens too: `--font-body`, `--font-display` and `--font-num` back `font-sans`, `font-heading` and `font-mono`. Default and Signal keep DM Sans / Sora / JetBrains Mono; Native puts the system font first (`-apple-system, BlinkMacSystemFont` = SF on Apple devices) and falls back to those same three everywhere else. Numbers stay `tabular-nums` through `<Money>` in every family.

**Family shapes (layer 4, ADR-078).** Components never know the family. A shape that is a value is a token above, defined in all six blocks with Default/Signal keeping today's look. A shape a value can't express is drawn by the family's own stylesheet, `src/app/themes/<family>.css`, from the component's `data-slot` hooks: Native draws `[data-slot=field] > [data-slot=checkbox]` (CheckField) as a switch, `[data-slot=icon-tile][data-tone]` (ListRow) as a solid tile with a white glyph, `[data-slot=page-title]` as a 34px large title on phones and the FormDialog sheet (`[data-slot=sheet-grabber]`) with 26px corners and the iOS grabber. Layouts never change per family. `native:` / `signal:` variants in a className fail `src/app/theme-slots.test.ts`.

To preview another theme inside the page, wrap it in `themeClasses(mode, family)` (Settings › Appearance does): every token inside resolves to that theme. Use `font-heading` / `font-sans` on text inside, since `font-family` is inherited as a computed value.

| Token | Use |
|---|---|
| `background` / `card` / `muted` / `popover` | The Four Floors (§4) |
| `success` / `warning` / `destructive` | Positive / caution / danger status |
| `unplanned` | Spend with no budget (amber in default, indigo in Signal and Native) |
| `info` | Informational status, neither good nor bad |
| `meter-track` | Unfilled part of meters and progress bars |
| `surface-glow` | Optional decorative wash for hero cards (`.surface-glow`); a theme sets `none` to opt out |
| `material` / `material-filter` / `material-sheen` / `material-edge` / `material-highlight` / `material-shadow` | Floating chrome over content: `.material` (phone nav), `.material-accent` (the "+" button, plus `material-accent*`), `.material-bar` (phone sticky bars, plus `material-bar*`). Default/Signal: flat frosted pill. Native: Liquid Glass (6px blur + saturate, sheen, specular rim, lift). No refraction. Never on cards or over data |
| `button-radius` / `button-radius-sm` / `button-outline-*` / `button-quiet-fg` | Button shape: radius, outline fill/border/text, ghost text. Native: capsule, grey fill with blue text, blue ghost |
| `control-fill` / `control-border` | Text-entry surface (`.control-surface`: inputs, selects, date/money/tag fields, textareas). Native: grey fill, no border |
| `segment-border` / `segment-thumb` / `segment-thumb-shadow` | SegmentedControl frame and sliding thumb |
| `chart-1` … `chart-8` | Data series. Never status colors. |

### Status → color: `lib/status.ts`

Domain states never pick classes themselves. Map the state to a `Tone` (`positive`, `caution`, `danger`, `unplanned`, `info`, `neutral`) with the helpers (`toneForCategorySeverity`, `toneForVaultStatus`, `toneForRecurringStatus`, `toneForBudgetUsed`, `toneForSavingsRate`, `toneForLiquidity`, `toneForBillDifference`, `toneForSpendDelta`, `toneForWalletRole`; health score: `toneForTier` / `toneForMetricStatus` in `lib/health-score-utils.ts`), and pass the tone to a component. `TONE_CLASSES[tone]` gives `text`, `soft`, `fill` and `color` (a CSS `var()` for SVG/charts) when a component doesn't fit.

### Components (`src/components/ds`)

| Component | Replaces |
|---|---|
| `Money` | Ad-hoc `font-mono` + `formatCOP` spans. Handles sign, `compact` ($ 14.4M) and tone. |
| `StatusChip` | Per-screen `statusClasses()` / `statusPillClasses()` helpers |
| `Meter` | Inline progress bars; supports a target tick and is a real `role="meter"` |
| `StatCard` | Overview `KpiCard`, the StatCard spec in §5 |
| `SectionHeader` | Uppercase section labels + "View …" links |
| `TextLink` / `TEXT_LINK_CLASSES` | The quiet "go on" link of a card or section ("Full analysis", "Manage", "Pay bills"): text-xs, muted, arrow icon, foreground on hover. The classes go on a button that opens a dialog. Teal is kept for primary actions and links inside a sentence. |
| `INLINE_LINK_CLASSES` | A link inside a sentence ("Add one via Manage cards."): teal, semibold, underline on hover. Not for standalone links (`TextLink`). |
| `ToggleLink` | Shows or hides part of a list or a value ("Show finished (3)", "Hide settled", "Show all 31"): ghost, text-xs, muted, eye icon. The label says the state; it never turns teal. A list's own "Show 3 more" footer row stays a full-width row. |

**Small quiet actions** (adding a row inside a form or list, clearing a selection or filters, a row's Payments / Share): `Button variant="ghost" size="sm"`, `h-7 gap-1 text-xs text-muted-foreground`, `size-3.5` icon when there is one. Never teal, never underlined.
| `PageHeader` + `HeaderAction` | Page title (display style), one-line description, `controls` and the page's one primary `action`. See "Page actions" below. |
| `ListRow` | Icon tile + title/subtitle + trailing rows (vaults, installments, debtors) |
| `ReadingGrid` | Label + amount readings that wrap instead of overflowing with long COP values |
| `ColorDot` | Dot in a user-chosen colour (account, card); muted token when there's none |
| `Masked` | Privacy masking: `MASK` ("•••", from `ds/mask.ts`) while `masked`, the children otherwise; fades the new state in on toggle. See "Privacy mode" below. |

### Icons: `lib/icons.ts`

- **Set: Phosphor** (ADR-076; replaces Lucide). **Regular** weight everywhere; **Fill** only for the current or selected state (active sidebar item, current bottom-nav tab). **Bold** only for a glyph on a coloured fill (the colour-swatch check). No other weights.
- **Sizes:** 16px inline (buttons, rows, `size-4`), 14px in chips, 20px in the sidebar (open and collapsed), 22–24px in the phone bottom nav and the "+" button. **In a tile** (a coloured square behind the icon) the icon is about 60% of the tile: 22px in a 36px tile (`size-9` → `size-5.5`), 20px in 32px, 18px in 28px. Smaller reads blurry: Phosphor regular's stroke is 1/16 of the icon, so below ~20px it lands on fractions of a pixel. Colour is `currentColor`; tone comes from the parent (`TONE_CLASSES`, `text-muted-foreground`), never a colour on the icon itself.
- **Metaphors:** one icon per concept, reused (one delete, one transfer, one "more"). Avoid stock AI/fintech clichés (sparkles, magic wands, rockets, generic dashboards) for new concepts; when no glyph fits a domain concept, propose a custom one drawn to Phosphor regular's grid and weight instead of a near miss.
- Import icons only from `@/lib/icons`, by semantic name: the role where there is one (`AddIcon`, `DeleteIcon`, `VaultIcon`, `TransferIcon`), the object otherwise (category icons, chevrons, arrows). It is the only module that imports the icon library; ESLint `no-restricted-imports` fails anywhere else, `components/ui` included.
- Need a new icon? Add an export there under a semantic name, reusing an existing one when the meaning is the same (one delete icon, one transfer icon).
- Type icon props as `IconComponent`. Category icons are stored as keys (`lib/category-keys.ts`) and mapped in `lib/category-style.ts`, so the library can change without touching data.
- **Own glyphs** (Installments, Advisor, Income split) are drawn on Phosphor's 256 grid with a 16-unit round stroke, path data in `lib/icon-paths.ts`, and take the same props as a Phosphor icon. A new one is drawn the same way and audited at 16px against its Phosphor neighbours before it goes in.
- **Category icons:** one per kind of category; two unrelated categories never share an icon, and a category should not end on the Tag fallback. Add the key, the registry entry and a name rule, ordered before any rule whose keyword the name also contains.
- **Merchant logos** (`lib/merchant-logos.ts`, `MERCHANT_ICONS`) replace the category icon on a ledger row whose note names the merchant. Always in the row's category colour, never brand colours. A merchant with no open logo keeps the category icon; never an initial or a hand-drawn copy of the mark.

### Motion

The app moves little, and only to explain a change: something moved to a new place, a value changed, something appeared. No decorative motion, no entrance animations on page load, no bounce on data.

| Token (Tailwind) | Curve | Use |
|---|---|---|
| `ease-spring` | Spring k260/c24, ~480ms, ~3% overshoot | Something that moves to a new place: the `SegmentedControl` thumb. |
| `ease-glide` | Spring k400/c40, ~430ms, no overshoot | Values that must never read past their target: `Meter` fills (`duration-500`), fades (`Masked`, `duration-300`). |

- Both are CSS `linear()` samples of a spring, defined once in a plain `@theme {}` block in `globals.css` (not `@theme inline`, which `theme-tokens.test.ts` requires in every theme block). Same in every theme.
- Never `transition-all` on layout, never `linear` or the generic `ease` for anything physical. Hover/colour changes keep Tailwind's default `transition-colors`.
- **Reduced motion:** `prefers-reduced-motion: reduce` sets every animation and transition to 0.01ms in `globals.css` (`@layer base`). Spinners (`.animate-spin`) keep turning: they mean "still working".
- Measure the DOM in `useLayoutEffect` and write styles there (the SegmentedControl thumb); no state per frame. Guard `ResizeObserver` (jsdom has none).

### Privacy mode

Privacy mode (`PrivacyToggle`) hides amounts without moving anything: the layout is the same with it on or off.

- Amounts: `<Masked masked>` around the `<Money>` (or `Money` inside a component that takes `masked`).
- Bars: `Meter masked` keeps the grey track and drops the fill; composition bars keep the track only.
- Chips and percentages stay and are masked (a liquidity chip turns `neutral` with "•••"), instead of `{!masked && …}`, which removes the element and makes the card jump.
- Rows can't be opened while masked (no edit dialog), so nothing hidden can be read from a form.

### Page actions

- **One primary action per page, top right of the `PageHeader`**: a `HeaderAction` (teal, 36px, plus icon, verb + noun: "Add transaction", "Add installment", "New vault"). Never at the bottom of a list or inside a section.
- **Page controls sit to its left, in outline** (`controls`): month navigation, `PrivacyToggle`, a secondary action such as Transfer. Nothing else in the header is teal.
- **One order for controls, on every page:** view (a `SegmentedControl` such as Analysis/Ledger, Pace/Months) · scope (month navigation, then `WalletMenu`) · toggles (`PrivacyToggle`, 3/6/12 mo) · the primary action. Below lg the view takes a line of its own (`max-lg:basis-full`), then scope and toggles share the next one.
- **Wallet scope is a menu, not a chip row** (`WalletMenu`): an outline button naming the wallet, opening every wallet with a check on the current one. Expenses remembers the pick (footnote in the menu); Trends Pace opens on it.
- **Month navigation has one slot beside the label** (`MonthStatusSlot`): "In progress" on the running month (hidden on phones, where the month is short: "Dec 2026"), a "Today" capsule on any other month that goes back to it. Same place, so nothing shifts.
- **Section actions stay in that section's `SectionHeader`** as small outline buttons (Manage cards, Add recurring, Add account, Add debtor); row actions stay on the row (Pay, Add entry).
- **Phones:** the global "+" next to the bottom nav is Add transaction, on every screen (it never changes meaning; it prefills the current wallet). The header keeps the page's own primary action, on the title row with `shortLabel` when the title is long ("Add", "Loan"); where that action *is* Add transaction (Overview, Expenses) it is hidden on phones (`AddTransactionButton className="max-sm:hidden"`). The controls get their own full-width row (the month navigation stretches, Privacy becomes an icon button).
- **Add transaction** is one dialog for the whole shell (`AddTransactionProvider` in the `(app)` layout); triggers call `useAddTransaction().openAddTransaction(walletId?)` instead of loading their own form data.

### Forms (`src/components/ds/form`)

Every modal form is built from these; no hand-rolled label or dialog styles.

| Component | Use |
|---|---|
| `FormDialog` + `FormFooter` | The modal: title, scrolling body, footer band with the actions on the right and an optional hint on the left ("Add an amount to save."). It is a bottom sheet on phones, with the footer always reachable: the sheet hangs from the bottom of the visible area, so it stays above the keyboard, and the focused field scrolls into view inside the sheet without moving the page (ADR-055). |
| `Field` | Label, muted "optional", hint or error. It also sizes the shadcn input/select inside it (40px, full width). |
| `FieldGroupLabel` / `FormReadout` | A group heading inside a form ("Optional links") / a read-only computed value ("Monthly payment $ 350.000"). |
| `MoneyInput` | Peso amounts. Holds a digit string and shows "$ 1.200.000" while typing, with the numeric keypad on phones. |
| `DateField` | Shows "Today, Oct 6" / "Mar 12, 2027" and opens the browser's own picker (`showPicker()`). No date library. Optional quick picks (Today / Yesterday); `clearable` adds an × for optional dates. |
| `OptionSelect` | Dropdown that always shows the option label (base-ui otherwise shows the raw value), with an optional leading icon or dot and an optional "None" → `null`. |
| `SegmentedControl` | 2–4 exclusive options. The selection is neutral, never a status colour. |
| `TagInput` | Tags as chips. The value is the same comma-separated string as before. |
| `ColorPicker` | Preset colours for something the user owns (vault, account, card); optional "No colour". |
| `CheckField` | A yes/no option: checkbox, label and hint, the whole row tappable. |
| `RowDeleteButton` (`components/shared`) | Delete inside a log list: first tap arms "Delete?", the second deletes. Never `window.confirm`. |

Labels are sentence case; uppercase is only for group headings. Primary actions are named for what they do ("Add expense", "Create expense", "Save changes").

Reference page: `/settings/design-system` (dev only) renders every token and component, motion and privacy masking included. Check it in all six themes (Settings › Appearance) after any token change.

### Rules

- No raw palette classes (`text-red-500`, `bg-black/50`), hex, `rgb()` or `oklch()` in components, pages or lib — use tokens. Enforced by `src/lib/design-system-guard.test.ts`. Exceptions are user data (category hues in `lib/category-style.ts`, colour presets in `lib/color-presets.ts`) and colours rendered outside the page (app icon, manifest, `themeColor`).
- Status color only through `lib/status.ts`.
- Money only through `<Money>`.
