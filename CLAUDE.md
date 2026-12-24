@AGENTS.md

# Finance Lab — Project Context

Personal finance tracking application for a single user. All amounts in COP (Colombian Peso).

## Stack

- **Framework**: Next.js 16 App Router + React 19 + TypeScript (read `node_modules/next/dist/docs/` before using an API — see AGENTS.md)
- **Database**: PostgreSQL (Docker locally) + Prisma ORM
- **UI**: shadcn/ui (base-nova style) + Tailwind CSS v4 + the app design system (`src/components/ds`, see "UI rules")
- **Charts**: Recharts 3
- **Tests**: Vitest (`npx vitest run`); lint gate: `npx eslint src` (complexity 12, cognitive 15, max 120 lines per function; grandfathered hits in `eslint-suppressions.json`)
- **Fonts**: Sora (headings) · DM Sans (body) · JetBrains Mono (numbers)
- **Theme**: six theme blocks — Default/Signal/Native × light/dark, chosen in Settings › Appearance (`theme` + `theme-family` cookies, read on the server; `THEME_FAMILY` env is only the fallback). Dark by default.
- **Hosting**: Local (Docker Compose) + Vercel (frontend) + Supabase (PostgreSQL)

## shadcn/ui version notes

This project uses the **base-nova** style of shadcn which uses `@base-ui/react` internally instead of Radix. Key differences:
- Components use a `render` prop instead of `asChild` for composition
- `Select.onValueChange` receives `(value: string | null, eventDetails)` — always guard against null
- `SidebarMenuButton`, `SidebarGroupLabel`, `SidebarMenuSubButton` all use `render={<Link href="..." />}` pattern

## Prisma

- Generated client output: `src/generated/prisma/`
- Import `PrismaClient` from `@/generated/prisma/client`
- Import enums (e.g. `BudgetType`) from `@/generated/prisma` (not the `/enums` subpath — webpack can't resolve it through the generated package's exports map)
- After schema changes: `nvm use node && npx prisma migrate dev --name <name>`
- After generate-only: `nvm use node && npx prisma generate`
- Client singleton in `src/lib/db.ts`

## Environment

- Docker Compose starts Postgres: `docker compose up -d`
- DB connection: `postgresql://financelab:financelab@localhost:5432/financelab`
- All DB-querying pages must export `export const dynamic = "force-dynamic"`

## Architecture

```
src/
├── app/
│   ├── page.tsx                  # Redirects to /overview
│   ├── globals.css               # Theme tokens: :root/.light, .dark, .signal, .dark.signal, .native, .dark.native
│   ├── themes/native.css         # Native family: data-slot redraws a token can't express (switch, solid tile, large title, sheet); ADR-078
│   └── (app)/                    # Sidebar shell
│       ├── overview/             # Home: balance, Safe to spend, what's left over this month, to-dos, known costs, coming up (ADR-092, ADR-093)
│       ├── expenses/             # Ledger + Analysis views (?view=ledger|analysis)
│       ├── installments/         # Credit-card installments
│       ├── loans/                # Savings & Loans: net worth, accounts, debtors
│       ├── vaults/               # Sinking funds + recurring expenses (per-expense envelopes, ADR-072)
│       ├── income/               # Declared income schedules + split on approval (ADR-069)
│       ├── trends/               # Pace (default: this period vs same days last period) + Months (health score, income vs spending, category trends)
│       ├── chat/                 # Advisor (agent)
│       └── settings/             # categories, rules, tags, wallets, mappings (legacy), appearance, design-system (dev only)
├── components/
│   ├── ds/                       # Design system: PageHeader, HeaderAction, Money, StatusChip, Meter, StatCard, SectionHeader, ListRow, ReadingGrid, ColorDot; ds/form: FormDialog, Field, MoneyInput, DateField, OptionSelect, SegmentedControl, TagInput, ColorPicker, CheckField
│   ├── ui/                       # shadcn primitives (don't restyle here)
│   └── <module>/                 # One folder per screen; big screens split into subfolders (overview/home, expenses/analysis, loans/debtors)
└── lib/
    ├── status.ts                 # Domain state → Tone → classes (TONE_CLASSES)
    ├── *-display.ts / *-utils.ts # Pure, tested display rules per module (vault-display, installment-display, loan-display, trend-utils, health-score-utils, category-status, home-insights, safe-to-spend-display, income-display, vault-allocation …)
    ├── financial-period-utils.ts # financialMonthYear, getFinancialPeriodBounds (UTC days); appToday / currentFinancialMonth for "today" (Bogotá), ADR-081
    ├── queries/                  # Server reads (Prisma)
    ├── actions/                  # Server Actions
    └── agent/, telegram/         # Advisor + Telegram capture
```

Decisions live in `docs/decisions.md` (ADRs); add one when a data rule changes.

## UI rules (design system)

Read `DESIGN.md` before building UI; §7 maps it to code. `/settings/design-system` (dev only) renders every token and component.

**Colours**
- Only theme tokens (`bg-card`, `text-muted-foreground`, `bg-meter-track`, `bg-chart-3` …). No raw palette classes (`text-red-500`, `bg-black/50`), hex, `rgb()` or `oklch()` in `src/components`, `src/app` or `src/lib`. `src/lib/design-system-guard.test.ts` fails on any hit, with file:line; its allowlist is only for colours that are user data or rendered outside the page.
- Status colours only through `src/lib/status.ts`: map the domain state to a `Tone` with a `toneFor…` helper, then use `StatusChip` / `Meter` / `Money tone` or `TONE_CLASSES[tone]`. Add a new `toneFor…` helper instead of picking classes in a component.
- Chart series use `chart-1…8`, never status colours.
- User-chosen colours (accounts, cards, wallets) render with `<ColorDot color={…}>`. Category hues come from `lib/category-style.ts`.
- Components never style per family (no `native:`/`signal:` classes; `theme-slots.test.ts`): a family shape is a token, or a `data-slot` drawn in `src/app/themes/<family>.css`.
- New tokens go in **all six** theme blocks in `globals.css` (`theme-tokens.test.ts` enforces it).

**Components and patterns**
- Icons: only from `@/lib/icons` by semantic name (`AddIcon`, `VaultIcon`); never import `@phosphor-icons/react` directly (ESLint fails; Phosphor regular, Fill for the current state, ADR-076). New icons are added there.
- Peso amounts: `<Money>` (use `compact` in tight spots). Privacy masking: `MASK` from `components/loans/lib/constants`.
- Rows of label + amount: `<ReadingGrid>`. It wraps instead of overflowing with long COP values.
- Cards: `rounded-2xl border border-border/60 bg-card p-5 sm:p-6`; the page's hero card adds `surface-glow`. Section labels: small uppercase `text-muted-foreground`.
- Lists are responsive grids (one markup, `sm:` columns), not a `<Table>` plus a separate mobile list.
- Page header: `PageHeader` with the page's one primary `HeaderAction` top right and outline `controls` beside it; section actions stay in their `SectionHeader` (DESIGN.md §7 "Page actions").
- Forms and modals: `FormDialog` + `FormFooter`, every control inside a `Field`; amounts with `MoneyInput`, dates with `DateField` (values stay `YYYY-MM-DD`; parse with `parseISODate`, never `new Date("YYYY-MM-DD")`, which is UTC midnight), dropdowns with `OptionSelect`. DESIGN.md §7 "Forms".
- Two to four exclusive options (form choices, list filters, page views like Analysis/Ledger or Pace/Months) are a `SegmentedControl`, never a hand-rolled pill group; a view switch navigates in `onChange` with `useOptimistic` so the thumb moves at once.
- Keep display rules (sorting, labels, which chip to show) in a pure `lib/*-display.ts` with tests; components stay presentational.
- Server components can't call client-only helpers (e.g. `buttonVariants`); use plain classes on `Link`.

**Building or changing a screen**
0. Mockups first, before code: add the screen's boards (desktop + phone, e.g. `TrendsPace` + `TrendsPacePhone`) to the mockup canvas **Finance Lab Home** (https://claude.ai/artifact/S5dE8QJ5YB8R6sV2oZEiHa), built from the **Finance Lab** design-system artifact (https://claude.ai/artifact/MvomguAM8P5TJVb4mREE5V: tokens in 6 themes, fonts, static component previews). Both are references for mockups only and don't auto-sync; the code follows DESIGN.md and the guard tests.
   - **Page:** the canvas has one page per topic (Home, Costs that come back, Expenses, Installments, Savings & Loans, Vaults, Income, Trends, Settings, Page patterns, Icons, Native theme). Use the page that fits. If none does, propose a new one (name + what goes in it) and wait for Daniel's OK before creating it.
   - **Row:** one titled row per design, the current one at the top of its page and older iterations below. Move the rows down to make room; never cover or delete an old iteration.
   - **Status note:** a sticky to the left of the row, starting with its status: Proposal (blue), Implemented (green), Implemented with changes (orange), Replaced (gray), On hold (purple). Then the ADR and what differs from the mockup.
   - **After shipping:** update the row's note, and the note of any row it replaces.
1. Check DESIGN.md §7 and an already-migrated screen (Home, Expenses, Vaults, Installments, Loans, Trends, Settings › Wallets).
2. Build from `components/ds` + tones; no new colour classes.
3. Check it at 1440px and 390px wide, light and dark, in all three families (Settings › Appearance).
4. Run `npx tsc --noEmit`, `npx eslint src`, `npx vitest run`.

## Data model summary

**Module 1 — Expenses**
- `ImportBatch` — one per month/year; re-importing the same month replaces the batch
- `Transaction` — raw MoneyLover rows; positive = income, negative = expense
- `MoneyLoverCategory` — discovered dynamically from imports (never pre-seeded)
- `AppCategory` — user-defined simplified categories with FIXED/VARIABLE budget
- `BudgetItem.isBill` — paid once a month; `Transaction.budgetItemId` links a payment to its bill (Pay bills, ADR-052)
- `CategoryMapping` — links MoneyLoverCategory → AppCategory (1:1)

**Module 2 — Installments**
- `Installment` — description, totalAmount, numInstallments, monthlyAmount, optional interest rate (German amortization)
- `InstallmentPayment` — records each paid slot; remaining is 0 once every slot is paid (ADR-065)

**Module 2b — Vaults + Income**
- `Vault`, `VaultEntry`, `RecurringExpense` (`vaultPriority` = priority order), `Vault.fundingCategoryId`, `VaultEarmark` — each entry's part per expense envelope; unassigned money covers in priority order (ADR-072). A vault is archived empty; money given back is a refund: use `incomeOf`/`spendOf` (`lib/refunds.ts`), never the sign alone (ADR-094)
- `IncomeSchedule` (occurrences derived, never stored), `IncomeAllocationRule` (vault/wallet + %, or a payment: name + category + fixed amount, ADR-092), `IncomeReceipt` (RECEIVED/SKIPPED), `IncomeAllocation` (ADR-069). Split vault moves are categorized expenses, not transfers (ADR-070)
- `Wallet.isSpending` — base of Safe to spend on Home (ADR-067/068); `InstallmentSuggestionDismissal`

**Module 3 — Loans**
- `SavingsAccount`, `Wallet`, `AccountEntry`, `Transfer`, `Debtor`, `Loan`, `LoanPayment`
- `Loan.transactionId` / `LoanPayment.transactionId` — money lent and repaid moves through linked `isTransfer` transactions in the "Loans" category; `InstallmentPayment.loanId` / `.transactionId` tie paid slots to their loan or "Pay all" transaction (ADR-060)

## MoneyLover import format (deprecated)

Import is retired: transactions are logged directly in the app (manual entry, Advisor, Telegram). The parser, `import.ts` action and `import-form.tsx` are kept and marked `@deprecated` because historical imported data still lives in the DB; `/settings/mappings` ("Legacy mappings") stays so that history remains categorised. Do not build on it, and never derive "the current month" from `ImportBatch` — use `financialMonthYear(new Date(), startDay)`.

Historical format:

XLSX file, sheet name "Transactions". Columns: `Id, Date, Category, Amount, Currency, Wallet, Note, With, Event, Members`.
- Negative amount = expense, positive = income (Salary)
- `With`, `Event`, `Members` are always empty in practice
- "Credit Cards" category = credit card payment (treated as expense)
- No ignored categories — all rows including Salary are stored

## Expense analysis KPIs

The `getMonthlyAnalysis()` query returns:
- **Top offenders** — top 3 non-OK categories, sorted Critical → Unplanned → Issue then by overspend
- **Savings Rate** — `realSavings / totalIncome * 100` (target ≥ 20%)
- **Fixed/Variable subtotals** — actual, budget, control for each group
- **Variable Burn Rate** — `variableActual / variableBudget * 100` (alert if > 100%)
- **Savings** — Real (Salary − Actual), Ideal (Salary − Budget), Gap, Unplanned spend
- **Category severity** — OK / Pending / Issue / Critical / Unplanned (Pending = fixed bill not paid yet while the month is open, ADR-048)

## Milestones

- [x] **Milestone 1** — Expense Tracker (import, category mapping, analysis dashboard)
- [x] **Milestone 2** — Installment Tracker (CRUD + month-end obligation summary)
- [x] **Milestone 3** — Loan/Debt Tracker (savings accounts, debtors, partial payments)
- [x] **Milestone 4** — Polish + deploy (Vercel + Supabase)
