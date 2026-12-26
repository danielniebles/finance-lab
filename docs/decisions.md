# Decisions

> Last updated: 2026-12-22

## ADR-001 — Next.js 15 App Router with async Server Components

**Decision:** All pages are async React Server Components in the `(app)` route group. DB queries are called directly inside Server Components (no internal API routes for data fetching). Every page that queries the database exports `export const dynamic = "force-dynamic"` to opt out of static rendering. Client mutations use Next.js Server Actions.

**Why:** Eliminates the `useEffect + fetch + useState` pattern. Server Components can `await` Prisma directly, and `revalidatePath` refreshes data without client-side fetch wiring. force-dynamic is required because all data is user-specific and changes on every import.

---

## ADR-002 — PostgreSQL + Prisma ORM

**Decision:** PostgreSQL is the database, accessed via Prisma Client generated into `src/generated/prisma/`. The schema lives in `prisma/schema.prisma`. Migrations use `prisma migrate dev`. The Prisma client singleton is exported from `src/lib/db.ts`.

**Why:** Prisma provides type-safe queries and a reliable migration workflow. The generated client is placed in `src/generated/` rather than `node_modules/.prisma/` to keep it visible in the repo and compatible with the build pipeline across environments (Windows dev + Docker Compose + Vercel/Supabase).

**Binary targets:** The schema specifies `["native", "windows", "linux-musl-openssl-3.0.x", "rhel-openssl-3.0.x"]` to cover local Windows dev, Docker Compose (musl), and the Vercel/Supabase production environment (RHEL).

---

## ADR-003 — shadcn/ui base-nova style (Base UI instead of Radix)

**Decision:** The project uses the `base-nova` variant of shadcn/ui which wraps `@base-ui/react` internally instead of Radix UI. This changes two APIs: components use a `render` prop instead of `asChild` for composition, and `Select.onValueChange` receives `(value: string | null, eventDetails)` — callers must guard against null.

**Why:** base-nova is the newer, actively-maintained shadcn direction with better accessibility primitives via Base UI. The API differences are small but must be respected to avoid broken composition.

---

## ADR-004 — Tailwind CSS v4 with tw-animate-css

**Decision:** Tailwind v4 is used with the PostCSS plugin (`@tailwindcss/postcss`). Animation utilities come from `tw-animate-css`. Theme tokens are defined in `globals.css` using CSS custom properties.

**Why:** Tailwind v4 removes the config file requirement and moves theme tokens to CSS. This project was initialized on v4 so no migration burden; the approach is idiomatic for the version.

---

## ADR-005 — MoneyLover XLSX as the sole import format

**Decision:** The app does not record transactions manually. All expense data comes from XLSX exports of the MoneyLover mobile app. The parser lives in `src/lib/parse-moneylover.ts`. Imports can come from a local file upload or from a Google Drive folder (`src/lib/actions/drive.ts`).

**Why:** MoneyLover is the user's existing habit for recording daily expenses. Building around its export format means no duplicate data entry — the phone app stays as the primary capture tool.

**Replace strategy:** Re-importing the same month runs `deleteMany` on the existing batch before creating a new one inside a single Prisma `$transaction`. This makes imports idempotent.

---

## ADR-006 — Derived balances (never stored)

**Decision:** Account balances, loan remaining amounts, and installment remaining debt are never stored. They are always computed at query time from the underlying ledger of entries, transfers, and payments.

**Why:** Storing computed values creates a second source of truth that must be kept in sync. The ledger approach (entries + transfers − loans + payments) is always correct regardless of when or how records are modified. The performance cost is acceptable for a single-user app with modest data volumes.

---

## ADR-007 — German amortization for installments

**Decision:** Installments use German (cuota decreciente) amortization: fixed capital per payment (P/n) plus decreasing interest on the outstanding balance. The `monthlyAmount` stored in the DB is always the capital portion only. The actual total due for payment k is computed via `computeInstallmentDue` in `src/lib/installment-utils.ts`.

**Why:** German amortization is the default used by Colombian retail credit and matches how the user thinks about their purchases. Storing only capital and recomputing interest at read-time avoids recalculation bugs if the interest rate were ever corrected.

---

## ADR-008 — Budget classification at the AppCategory level with item-level type

**Decision:** Each AppCategory can have multiple `BudgetItem` lines, each independently typed FIXED or VARIABLE. The category's effective `BudgetType` is FIXED if all items are fixed, VARIABLE if all are variable, or MIXED if both exist. Severity classification rules differ by type: FIXED categories flag deviations from exact budget; VARIABLE/MIXED categories use percentage thresholds (OK ≤100%, Issue 101–120%, Critical >120%).

**Why:** Real spending doesn't fit neatly into one type per category. A "Bills & Utilities" category might have a fixed internet subscription and a variable electricity estimate. The item-level granularity lets the budget reflect reality while still computing a single severity per category for dashboard display.

---

## ADR-009 — AI Advisor with live financial snapshot

**Decision:** The AI advisor is backed by Claude Haiku (`claude-haiku-4-5-20251001`) via the Anthropic SDK, called from a streaming API route at `src/app/api/chat/route.ts`. On every request, a plain-text financial snapshot is generated from live DB data (`getFinancialSnapshot`) and injected as the system prompt. Conversation history (last 20 messages) is persisted in the `ChatMessage` table and replayed on each call.

**Why:** Giving the model live, structured financial data avoids hallucinated numbers. Claude Haiku is used (not Sonnet/Opus) to keep per-message costs low for a personal app. Streaming via `ReadableStream` + text/plain gives responsive UX without a third-party streaming library.

---

## ADR-010 — Google Drive integration for imports

**Decision:** In addition to local file upload, the import form can list and fetch files from a designated Google Drive folder using a service account (`GOOGLE_SERVICE_ACCOUNT_JSON` env var). Drive auto-converts uploaded XLSX to Google Sheets format, so the download step detects the MIME type and uses the export endpoint for Sheets or `alt=media` for raw XLSX files.

**Why:** The user stores MoneyLover exports in Google Drive after syncing from their phone. The Drive integration removes the manual download → upload step.

---

## ADR-011 — Health Score as cross-module composite metric

**Decision:** A numeric Health Score (0–100) aggregates data from all three modules into four equally-weighted metrics of 25 points each: Savings Rate (expenses module), Variable Burn Rate (expenses), Installment Burden (installments), and Liquidity Ratio (loans). Displayed on the Overview page with a month-over-month delta.

**Why:** The Overview page needs a single headline that reflects the user's overall financial position across all modules. The four metrics were chosen because they represent the primary failure modes: not saving enough, overspending discretionary, over-committed in installments, and capital trapped in uncollected loans.

---

## ADR-012 — Cookie-based theme persistence (no next-themes SSR flash)

**Decision:** The active theme (`dark` or `light`) is stored in a plain cookie (`theme=dark`) set by the sidebar toggle button. The root layout reads the cookie server-side and adds the appropriate class to `<html>`. `next-themes` is listed as a dependency but is not used for this mechanism.

**Why:** Cookie-based persistence means the correct theme class is present on the server-rendered HTML, eliminating the flash-of-wrong-theme that client-side `localStorage` approaches produce. The sidebar footer button updates both the DOM class and the cookie synchronously.

---

## ADR-013 — prisma.config.ts must mirror directUrl from schema.prisma

**Decision:** `prisma.config.ts` (project root) must always include `directUrl: env("DIRECT_URL")` in its datasource block, mirroring the same field in `prisma/schema.prisma`.

**Why:** When `prisma.config.ts` is present, Prisma uses it as the authoritative datasource configuration and silently ignores the `datasource db` block in `schema.prisma`. This means a `directUrl` defined only in `schema.prisma` has no effect when `prisma.config.ts` exists. Without `directUrl`, all database connections — including `prisma migrate deploy` DDL statements — are routed through the pgbouncer pooler (port 6543). pgbouncer does not support DDL in transaction mode, so migrations hang indefinitely. Fix: always keep `directUrl` in both files. If `prisma.config.ts` is ever removed, the `schema.prisma` entry still applies.

---

## ADR-014 — Vaults are a standalone ledger (not liquidity)

**Decision:** The Vaults module maintains its own `Vault` / `VaultEntry` ledger. Vault balances are never added to `SavingsAccount` balances, never factored into the Liquidity Ratio KPI, and never represented as `AccountEntry` records. Vault balance = `sum(VaultEntry.amount)` — computed, never stored (ADR-006 applies).

**Why:** Vaults are earmarked goal pockets, not liquid capital. Including vault balances in the liquidity view would inflate
 available funds and understate loan exposure. Keeping the ledgers separate means the Loans module accurately reflects deployable liquidity and the Health Score's Liquidity Ratio remains meaningful. The trade-off is that "total savings" across all vehicles requires an explicit cross-module sum, but that is a future dashboard concern.

---

## ADR-016 — Plan layer beside Actuals

**Decision:** Finance Lab adopts a two-layer model: **Actuals** (imported transactions, computed balances, severity — the record of what happened) and **Plan** (expected non-monthly outflows and, in future phases, expected inflows). The app's reconciliation job is comparing the two: given what's coming, what must be set aside this month, and where will you actually land? Plan inputs are material (above a meaningful threshold relative to income) and non-monthly by design — small noisy spending stays absorbed by the variable budget. Setup effort scales to stakes.

**Why:** The existing monthly budget can only represent costs that are smooth and monthly. Every recurring pain (annual taxes, semiannual insurance, birthday gifts) shares one root cause: there is no model of the future that isn't monthly. The Plan layer fixes this without changing the import habit.

**Re-spread is the default for shortfalls:** `requiredThisMonth = remaining / periodsLeft` is always recomputed from the current balance and next due date. Falling behind one month silently raises the next month's requirement — no auto-debt, no auto-raid of savings. See `docs/financial-model.md` for the full north-star model.

---

## ADR-017 — Recurring expense registry feeds a RECURRING vault

**Decision:** `VaultGoalType` gains a third value `RECURRING`. A `RECURRING` vault's `requiredThisMonth` is `sum(monthlySetAside(item))` over its linked `RecurringExpense` records — not a deadline split. The vault holds the money; the registry (`RecurringExpense` + `RecurringExpensePayment`) is the calendar. On payment, `nextDueDate` advances by `cadenceMonths` via `rollCycle()` inside a `prisma.$transaction`. The withdrawal from the vault is an ordinary `VaultEntry` with a negative amount, reusing the existing vault ledger. Balances are never stored (ADR-006 applies).

**Why:** Keeping sinking-fund money as a vault reuses the entire vault ledger, banner, status classification, and agent surface. A separate account or balance column would create a second source of truth. The `RECURRING` vault shape is the minimal addition that unblocks the non-monthly planning use case without blurring the Loans/Vaults boundary (ADR-014).

---

## ADR-015 — Agent upgrade: tool use + propose-then-confirm (supersedes ADR-009)

**Decision:** The AI advisor (`src/app/api/chat/route.ts`) was rewritten from a static-snapshot streamer to a tool-use loop. Model upgraded to `claude-sonnet-4-6`. The system prompt is minimal (role, date, currency, current module context). On each turn the model calls read tools to fetch exactly the data the question needs, and proposal tools to surface action cards. Proposal tools never mutate — they emit a `{"type":"proposal"}` NDJSON event. Mutation only happens when the user clicks Approve on an action card, which calls the pre-validated server action directly from the client. Transport changed from `text/plain` streaming to NDJSON (`application/x-ndjson`), one JSON object per line.

**Why:** The old advisor could only reason over a pre-baked ~2000-token snapshot injected on every message. The tool-use approach lets the model fetch only what it needs (cheaper per-call) and reason over live, granular data (individual transactions, any historical month, vault obligations). The propose-then-confirm gate means a misbehaving or hallucinating model can propose a bad action but can never silently mutate data. The existing server actions (which carry all validation) remain the only write path. `docs/agent.md` is the canonical spec for tool definitions and domain rules.

---

## ADR-019 — Forecasting from trend history (Phase C)

**Decision:** `getForecast(month, year)` reads the last 6 import batches via `getTrends`, feeds per-category spend history into `predictCategoryLanding` (recency-weighted mean ± 1 std), and projects a month-end savings rate. One read tool (`get_forecast`) surfaces this to the agent. No schema change, no proposal tool.

**Why:** Landing lower than expected (pain #2) can be addressed purely from existing import history — no new import habit, no mid-month workflow. The forecast is historical: it does not read current-month actuals. Mid-month pacing (reading a partial import to compute spend-so-far) requires an in-progress flag on ImportBatch (ADR-005 extension) and is explicitly deferred to the backlog.

**Thin data:** When fewer than 3 months of history exist, `dataSufficiency = "thin"` and the UI/agent stays quiet — no fabricated numbers.

**Income source:** Phase B (getIncomePlan) not yet shipped; expectedIncome falls back to trailing income average from getTrends.

---

## ADR-021 — Vault funding: optional account source (amends ADR-014)

**Decision:** A `VaultEntry` may now carry an optional `sourceAccountId` (FK → `SavingsAccount`). Sourced entries reduce that account's computed `available` balance — the money moves out of the savings pool and into the vault. Sourced vault money is tracked in a new `inVaults` figure reported by `getLoansOverview()`. `inVaults` is displayed as a standalone "Earmarked in vaults" figure and is NEVER rolled into `totalSavings`. The formulas `totalSavings = available + inLoans` and `liquidityRatio = available / totalSavings` are unchanged; the Health Score (ADR-011) is untouched. `netWorth = totalSavings + inVaults` is the conserved quantity (shown as an informational line). Unsourced contributions remain notional earmarks and are unchanged from ADR-014. Existing entries get `sourceAccountId = null` (backward compatible, no backfill).

---

## ADR-022 — Multi-channel agent via neutral ProposalDescriptor + shared resolveProposal

**Decision:** The agent core (`run-agent-turn.ts`) is channel-agnostic. It emits `ProposalDescriptor` objects and returns `AgentTurnResult`; it knows nothing about React or Telegram. Channel-specific rendering lives in thin adapters (`action-card.tsx` for web, `render.ts` for Telegram). Both channels approve through a single server-side `resolveProposal()` in `execute-proposal.ts`, which looks up a persisted `PendingProposal` and runs the mapped server action. This replaces web's previous client-side execution of server actions from `action-card.tsx`. The Telegram webhook is locked to a single authorized `chat_id` (hard allowlist) and verified with a webhook secret token. Propose-then-confirm (ADR-015) is intact on every channel.

**Why:** A single write path is easier to audit and extend. The channel-agnostic core means adding WhatsApp or any other channel only requires a new renderer and webhook handler — no changes to the agent brain.

---

## ADR-023 — Agent write-scope expansion (installments, loans, debtors, payments)

**Decision:** The agent gains proposal tools for: creating installments (`propose_create_installment` with true-cost preview), marking cuotas paid (`propose_mark_installment_paid`), creating loans (`propose_create_loan`), recording repayments (`propose_record_loan_payment`), importing from Drive (`propose_import_from_drive`), and undoing the last conversational write (`propose_undo_last`). All map to existing validated server actions. New entities (debtor, credit card) may be created within the same proposal card; savings accounts may NOT be auto-created (ask user). Propose-then-confirm (ADR-015) is unchanged. Money-moving cards state: source account, any new entity being created, cuota math + total interest (installments), resulting balance change. `execute-proposal.ts` stores `createdId` back into `PendingProposal.params` after each create action so undo can reference it. A `PendingProposalStatus` value `"undone"` is added to mark reversed proposals.

**Why:** Conversational data entry reduces friction for recurring operations (buying on credit, lending money, marking a monthly cuota) without bypassing any validation. The true-cost preview surfaces the real cost of financed purchases — information the user currently computes manually. Centralizing all writes through `resolveProposal()` (ADR-022) means undo is implementable via a reverse-map without any new write paths. Telegram surfaces an ↩ Undo inline button after each approved reversible action.

---

## ADR-024 — Partial import batches (IN_PROGRESS / FINAL) — extends ADR-005

**Decision:** `ImportBatch` gains a `BatchStatus` enum (`IN_PROGRESS` | `FINAL`, default `FINAL`). Heuristic: if the parsed period's month equals the current calendar month, the import is flagged `IN_PROGRESS`; end-of-month re-imports flip it to `FINAL` (or the agent can override via `propose_import_from_drive`). `IN_PROGRESS` batches are excluded from historical baselines: `getTrends()`, forecast history (ADR-019), and `getHealthScore()`. They ARE used for current-month analysis (`getMonthlyAnalysis`) but the response includes `isInProgress: true` so the UI can badge "in progress". Re-importing the same month still replaces the batch (ADR-005 unchanged). When an `IN_PROGRESS` batch exists for the target month, `getForecast()` enters pacing mode: it blends actuals-so-far with the historical prediction (60/40 split) to compute a projected landing, and returns `pacingMode: true`, `spentSoFar`, `projectedVariableSpend`, `daysElapsed`, and `daysInMonth`.

**Why:** Mid-month imports are more useful than month-end imports for course-correction, but a partial month looks artificially under-budget and would corrupt multi-month trend analysis and forecast history if treated as final. The status flag resolves the conflict: partial months are visible in the current-month view while being invisible to the historical baseline.

---

## ADR-025 — System prompt is a single source in code (`prompt.ts`); `agent.md` is documentation

**Decision:** The full runtime system prompt lives in `src/lib/agent/prompt.ts`, exported as `buildSystemPrompt({ now, context })`. `run-agent-turn.ts` imports and calls it — no inline prompt string remains in the call site. Tool schemas (the `TOOLS` array) stay in `run-agent-turn.ts` by necessity. `docs/agent.md` is now a human-readable description of the agent's behavior, not the source of truth for the words the model sees.

**Why:** The prompt text previously existed both as an inline string in `run-agent-turn.ts` and as prose in `agent.md`, kept in sync by hand. They had already drifted (the doc still referenced `route.ts` after the Telegram refactor moved the prompt). A single code source eliminates the drift: to change the agent's behavior, you edit `prompt.ts`; to understand the intent, you read `agent.md`.

---

## ADR-026 — Proposal actions: identifier = tool name; single Action Registry

**Decision:** The proposal tool name (`propose_*`, verbatim, no transformation) is the canonical action identifier across: the tool schema, `PROPOSAL_TOOLS`, `PendingProposal.action`, the executor, and undo. `src/lib/agent/actions.ts` exports `PROPOSAL_ACTIONS` (the registry, keyed by exact tool name) and `REVERSIBLE_ACTIONS` (derived subset). `run-agent-turn.ts` derives `PROPOSAL_TOOLS` from `Object.keys(PROPOSAL_ACTIONS)` and stores `toolBlock.name` verbatim. `execute-proposal.ts` dispatches via `PROPOSAL_ACTIONS[proposal.action]` with no case mapping. Web and Telegram both approve through `resolveProposal()` — channel unification (ADR-022) is maintained.

**Why (root cause fixed):** Prior to this ADR, three naming conventions coexisted: the producer stripped `propose_` (stored `create_vault`), the executor switch used `propose_*` for vault/recurring cases but camelCase for Drive/installments/loans (`importFromDrive`, `createInstallment`, `createLoan`, `recordPayment`, `undoProposal`). Zero cases matched → every approval threw "No handler for action." The second bug: `fileName` was absent from the `propose_import_from_drive` tool schema, so the confirmation card showed the raw file ID and `ImportBatch.filename` was wrong. The registry eliminates the transform at the source, so the mismatch class is structurally impossible. `fileName` is now an optional schema field, with a fallback `listDriveFiles()` lookup when omitted.

---

## ADR-027 — Savings-account proposal tools + ask-XOR-propose rule

**Decision:** The agent gains two proposal tools mapping directly to existing `SavingsAccount` server actions: `propose_account_adjustment` (`createEntry({ type: "ADJUSTMENT" })` — a signed, no-repayment-expected debit/credit/correction on one account) and `propose_transfer` (`createTransfer()` — moves money between two of the user's accounts). Both resolve account name → id via `getLoansOverview()` and, like `propose_create_loan`, NEVER auto-create a `SavingsAccount` — an unresolved name returns a `blockingMessage` listing the real accounts. `createEntry`/`createTransfer` (`src/lib/actions/loans.ts`) now return the created row so `executeAccountAdjustment`/`executeTransfer` can store `createdId` for undo (`deleteEntry`/`deleteTransfer`), following the same store-then-delete pattern as `propose_create_loan`. `prompt.ts` gains explicit rules: (a) one turn is a question OR a proposal, never both — ask one concise question with no proposal call if any field is missing/ambiguous, propose only once everything is known; (b) a savings account is not a vault — balance changes and transfers use these two tools, never `propose_vault_*`; (c) a gift or direct expense out of an account is an account adjustment, not a loan — `propose_create_loan` is reserved for money expected back from a named debtor. Telegram (`src/app/api/telegram/route.ts`) and web (`src/app/api/chat/route.ts`) now always persist a combined assistant turn — `[text, proposalSummary].filter(Boolean).join("\n\n")` — instead of persisting only `if (result.text)`, so a turn that only emitted a proposal (no text) still threads into the shared `ChatMessage` history the next turn reads back.

**Why:** Before this fix there was no tool for a direct savings-account operation, so the model reached for the nearest wrong one — mislabeling an account as a vault, inventing a loan for a gift, or hallucinating an import — because no correct option existed. Persisting only `result.text` silently dropped proposal-only turns from history, so the model couldn't see what it had already asked or proposed and re-asked or drifted to a different tool across turns. Fixing the missing capability, the persistence gap, and the prompt ambiguity together (rather than any one in isolation) removes all three observed symptoms at their root cause.

---

## ADR-028 — External ingest channel (`/api/ingest`)

**Decision:** A third channel over `runAgentTurn()` — `POST /api/ingest` — lets an external authenticated client (an iPhone Shortcut forwarding a bank notification) send free text to the agent. Auth is a plain bearer-secret comparison (`Authorization: Bearer <token>` against `process.env.INGEST_SECRET`, mirroring the existing `TELEGRAM_WEBHOOK_SECRET` check precedent — no timing-safe comparison, consistent with the rest of the codebase). The endpoint validates `{ text }` is non-empty, returns `200 { ok: true }` immediately, and defers the actual work to `after()`. The agent turn's reply and any proposal cards are always routed to Telegram — there is no ingest-specific UI, so the approve loop closes where the user already is. The Telegram webhook's `handleTextMessage` and the new ingest route both now call a single shared helper, `runTurnAndDeliverToTelegram()` (`src/lib/agent/deliver-to-telegram.ts`), which owns history loading, `saveMessage`, the `runAgentTurn({ channel: "telegram" })` call, combined assistant-turn persistence (ADR-027), and delivery to `TELEGRAM_ALLOWED_CHAT_ID`. `ChatMessage.channel` widens from `"web" | "telegram"` to `"web" | "telegram" | "shortcut"` to tag the new channel; `runAgentTurn()`'s own `channel` param is unchanged (`"telegram"` always, since delivery is always Telegram regardless of entry point) and `PendingProposal.channel` is unaffected for the same reason.

**Why:** Extracting the shared helper means the Telegram webhook and the ingest endpoint literally cannot diverge in behavior — same history load, same persistence shape, same delivery path — rather than two call sites that started identical and drifted over time. Routing ingest replies to Telegram (instead of building a second UI) reuses the entire propose-then-confirm surface (ADR-015) for free. No transaction-proposal tool exists yet, so today the agent simply explains it can't add a transaction — that's expected, not an error; the endpoint's job is only to get external text into the same agent + approval loop everything else already uses.

---

## ADR-029 — Agent history window loads most-recent N (chronological); ingest echoes source text

**Decision:** `loadHistoryWithIncoming()` (`src/lib/agent/deliver-to-telegram.ts`) now fetches `ChatMessage` with `orderBy: { createdAt: "desc" }, take: 20`, then `.reverse()`s the result back to chronological order before appending the incoming message. The web route (`src/app/api/chat/route.ts`) is now consistent — it previously fetched the entire table (`orderBy: "asc"`, no `take`) and sliced the last 20 client-side; it now does the same `desc + take: 20 + reverse` fetch instead of loading the whole table. Additionally, `runTurnAndDeliverToTelegram()` now echoes the raw ingested text to Telegram (`📥 Procesando: <text>`) before running the agent turn, gated to `channel === "shortcut"` only — normal Telegram messages are already visible in the chat, so they are not double-echoed.

**Why (root cause fixed):** The prior query used `orderBy: { createdAt: "asc" }, take: 20` — `asc` + `take` returns the 20 **oldest** rows in the table, not the most recent. Once a conversation exceeded 20 messages, the agent was permanently reading ancient history plus the current message, blind to everything recent — including the turn it had just sent. This is why a short reply like "Variable expenses" (answering the agent's own prior question) was misread as a fresh, unrelated request: the question it was answering had already scrolled out of the ever-stale 20-oldest window. Fetching `desc + take: 20` then reversing gets the most recent 20 messages in chronological order, without loading the whole table. The ingest echo separately fixes a visibility gap: previously an ingested bank message produced no visible trace in Telegram before the agent's reply, so the user couldn't verify what the agent was actually extracting from.

---

## ADR-030 — Manual transactions + bot-primary/backfill dedup

**Decision:** `Transaction` gains a `source` enum (`MONEYLOVER | MANUAL`, default `MONEYLOVER`) and its `batchId`, `externalId`, and `moneyLoverCategoryId` become nullable — null for MANUAL rows, populated for MONEYLOVER rows exactly as before. A new direct `appCategoryId` (+ `appCategory` relation, with a back-relation `AppCategory.transactions`) is the category link for MANUAL rows. **Category resolution rule, applied everywhere a transaction's category is read:** `appCategoryId ?? moneyLoverCategory?.mapping?.appCategoryId`. `src/lib/actions/transactions.ts` exposes `createTransaction()` (creates a MANUAL row, `batchId/externalId/moneyLoverCategoryId: null`) and `deleteTransaction()` (undo). The read/aggregate queries (`getMonthlyAnalysis`, `getTrends`, `getCategoryTransactions`, the chat snapshot) switched from batch-scoped (`where: { batchId }`) to date-range-scoped (`where: { date: { gte, lt } }`, via the new `getFinancialPeriodBounds()` helper in `src/lib/financial-period-utils.ts`, which inverts `parse-moneylover.ts`'s `financialMonthYear` logic), so a MANUAL transaction with no batch is aggregated by which financial-month bucket its date falls into. `getAvailableMonths()` (replacing batch-only "available months") unions `ImportBatch` months with financial-period months derived from MANUAL transaction dates, so a month captured entirely by the bot still appears in the period selector. On import (`importBuffer` in `src/lib/actions/import.ts`), existing MANUAL transactions for the batch's period are pre-fetched once; a parsed MoneyLover row is skipped as a duplicate when a MANUAL transaction matches on the same calendar day + exact amount (deliberately conservative — day+amount only, not wallet/merchant, to avoid wrongly dropping a real second transaction). Import returns `{ imported, skippedAsDuplicate, count }`.

**Why:** The bot becomes the primary expense-capture path (live Telegram/ingest capture of bank notifications), with the weekly MoneyLover XLSX import demoted to a backfill for whatever the bot didn't catch live (cash, missed alerts) — without losing MoneyLover's existing category-mapping machinery for import rows, and without double-counting a transaction the bot already recorded. The date-range query switch (rather than keeping batch-scoped queries and giving MANUAL rows a synthetic/shared batch) keeps `ImportBatch` meaning exactly one thing — a MoneyLover import run — instead of overloading it as a generic "month bucket," which would have muddied `getImportBatches()`'s meaning and the batch-replace-on-reimport invariant (ADR-005). The conservative day+amount dedup key trades a small chance of a missed duplicate (a second real transaction with the exact same amount on the same day) for zero risk of wrongly discarding a distinct, legitimate transaction — the safer failure mode for financial data.

---

## ADR-031 — Editable proposal fields

**Decision:** `ProposalDescriptor` (and the underlying `PendingProposal`) gains an optional `editable: EditableField[]` — `{ field, label, selectedId, options: { id, label }[] }[]` — populated by a resolver at proposal-creation time (not only mutated later) and persisted onto `PendingProposal.editable` (a `Json?` column added in the same migration as ADR-030, unused until this pass). `propose_add_transaction` is the first (and so far only) tool to populate it: the category is deliberately excluded from the static `fields` array and shown only through `editable`, with a synthetic `{ id: "__other__", label: "Otra…" }` option always last. One shared mutation, `applyProposalEdit(proposalId, field, optionId)` (`src/lib/agent/apply-proposal-edit.ts`), updates `PendingProposal.params[field]` and `editable[fieldIndex].selectedId` together, rejects edits on a non-pending proposal or an unrecognized field/option, and returns a re-rendered `ProposalDescriptor` (title reused as-is, `fields` rebuilt via the existing generic `buildProposalFields(params)` formatter rather than a full domain re-resolve). Both channels call this one function: Telegram via new index-based `callback_data` formats — `${proposalId}:eopen:{fieldIdx}` (reveal options, read-only), `${proposalId}:e:{fieldIdx}:{optIdx}` (apply + re-render, does **not** approve), `${proposalId}:eback` (restore the default card) — resolved against the already-persisted `editable[fieldIdx].options` so no agent re-run is needed; and web via a new `POST /api/proposals/edit` route (`{ proposalId, field, optionId }`), mirroring `POST /api/proposals/resolve`'s shape, consumed by a following Frontend pass. Indices are used in `callback_data` (not raw ids) specifically to stay well under Telegram's 64-byte limit regardless of id length. Approve/Dismiss behavior is completely unchanged for every existing proposal tool — none of them populate `editable`, so this is strictly additive.

**Why:** Prior to this, any wrong guess on a proposal (e.g. the wrong category) required dismissing the whole card and re-prompting the agent — clunky for the single highest-volume proposal type (adding a transaction from a bank message), where the amount/date/wallet are almost always right but the category guess is the one field worth double-checking. Editing in place, without a full agent turn, keeps the fix cheap and keeps propose-then-confirm intact: an edit only ever mutates the *pending* proposal's draft params, never approves — Approve still commits explicitly, now with whatever value is currently selected. Storing the option list on `PendingProposal.editable` at creation time (rather than recomputing it at edit time) means the index→id lookup for Telegram's compact callback format never needs to re-run the agent or re-query "what were the options" — it's a pure DB read.

---

## ADR-032 — Counterparty rules: the dictionary + CRUD layer

**Decision:** A new `CounterpartyRule` model is the dictionary that will eventually let a bank-message transfer to a known account/merchant/sender auto-categorize and route to the right wallet, instead of the user picking a category every time (e.g. "transfer to account 617…" is a payment to *Pets*, not a self-transfer). Fields: `matchType` (`ACCOUNT | MERCHANT | SENDER | KEYWORD`), `matchValue` (normalized on write), `direction` (`EXPENSE | INCOME | ANY`, default `ANY`), `appCategoryId` (→ `AppCategory`, new back-relation `AppCategory.counterpartyRules`), `wallet` (a plain string label — no first-class Wallet model, matching `Transaction.wallet`'s existing shape), `autoRecord` (default true), `recurring` (default false) + `expectedAmount` (foundation for Phase 3's cadence validation, unused here), `notes`, and `matchCount`/`lastMatchedAt` (bookkeeping for a later matching pass). `normalizeMatchValue(matchType, raw)` lives in its own file, `src/lib/normalize-match-value.ts`, rather than inside `actions/` or `queries/`, specifically because it is shared by two layers that must never drift apart: the CRUD write path here, and a later ingestion rule-matching pass that will normalize an extracted counterparty value the identical way before looking up a rule. It strips to digits-only for `ACCOUNT`, and trims + uppercases for `MERCHANT`/`SENDER`/`KEYWORD`. `createCounterpartyRule`/`updateCounterpartyRule` always normalize before writing — a stored `matchValue` is never raw. This pass adds only the data model, `src/lib/actions/counterparty-rules.ts` (create/update/delete), `src/lib/queries/counterparty-rules.ts` (`getCounterpartyRules()` — one query serving both the future settings page and the new `get_counterparty_rules` agent read tool), and three agent proposal tools (`propose_create_counterparty_rule`, `propose_update_counterparty_rule`, `propose_delete_counterparty_rule`) registered in `PROPOSAL_ACTIONS`/`TOOLS`/`RESOLVER_REGISTRY` exactly like existing three-verb CRUD tools (e.g. the vault trio). Category-name resolution in these resolvers deliberately **blocks** on an unresolved name instead of silently falling back to a default (the pattern `resolveAddTransaction` uses) — a rule attached to the wrong category would silently misroute every future matching transaction, unlike a transaction proposal card where the category is directly editable. Only `propose_create_counterparty_rule` supports undo (delete-the-just-created-rule, the same `createdId`-store-then-delete pattern as `propose_create_loan`); update/delete do not, consistent with `propose_update_vault` also having no undo today — a generic before/after-snapshot undo for updates/deletes doesn't exist anywhere in this codebase yet and is out of scope here.

**Explicitly out of scope (a second, later pass):** ingestion rule-matching (`matchCounterpartyRule`), the auto-record-and-notify exception to propose-then-confirm, learn-from-corrections, and any `prompt.ts` wiring. That pass gets its own follow-up ADR. This ADR covers only the dictionary's schema and its CRUD surface.

**Why:** Building the data model and CRUD layer first — without touching ingestion, the prompt, or Telegram delivery — lets the schema and normalization contract get reviewed and tested in isolation, and gives the settings-page Frontend pass and the ingestion Backend pass a stable, already-migrated foundation to build against instead of landing all of Phase 2 as one large, harder-to-review change.

---

## ADR-033 — Counterparty rules: auto-record with reversible notification (the propose-then-confirm exception)

**Decision:** `propose_add_transaction`'s tool schema gains optional `counterpartyAccount`/`counterpartyMerchant`/`counterpartySender`/`direction` fields — the model extracts these from a bank message exactly as it already extracts amount/date/wallet/note, no new capability. `resolveAddTransaction` (`src/lib/agent/proposals/transactions.ts`) consults `matchCounterpartyRule()` (new, in `src/lib/queries/counterparty-rules.ts`) with whichever candidates were provided, tried in priority order ACCOUNT → MERCHANT → SENDER (a single bundle call, not one per matchType, so the priority order and the `direction` filter live in one place), normalized via ADR-032's `normalizeMatchValue`. On a match where `rule.autoRecord` is true AND the amount/date pass a simple confidence check (`isConfidentTransaction`: amount is finite, date parses — deliberately not a scoring system), the resolver short-circuits into `autoRecordFromRule()` (new file, `src/lib/agent/auto-record-transaction.ts`): it calls `createTransaction()` immediately using the **rule's** `appCategoryId`/`wallet` (never the message's guessed category or stated account — this is the whole point: "transfer to account 617…" is a payment to whatever the rule says, not a self-transfer), bumps the rule's `matchCount`/`lastMatchedAt` via a new `bumpCounterpartyRuleMatch()` (deliberately a separate explicit step from the lookup — a match that wasn't ultimately used, e.g. `autoRecord: false` or a low-confidence parse, must not count as a real match for Phase 3's future cadence validation), and persists a `PendingProposal` row **already `status: "approved"`**, with `params.createdId` set to the new transaction's id — the identical shape `undoAddTransaction` already expects. This is the key reuse insight: because `propose_add_transaction` already has `undo: deleteTransaction` registered and reversible/approved-status proposals already drive the existing `↩ Undo` button (`REVERSIBLE_ACTIONS` check in `sendUndoButtonIfReversible`, `undo:{proposalId}` → `handleUndoCallback` → `executeUndo`), creating this row pre-approved means the notification's `↩︎ Deshacer` button reuses that exact callback format with **zero new undo code**. The signal that a resolver already performed its own write is a new optional `ResolvedProposal.autoRecorded: { transactionId, proposalId, message }` (`proposals/shared.ts`); `processProposalToolBlock` (`run-agent-turn.ts`) checks it before the normal params/title/fields path and short-circuits — no proposal card, no second `PendingProposal` row, just the `message` returned as the tool_result so the agent turn completes normally. `AgentTurnResult` gains a matching `autoRecorded: AutoRecordedNotice[]` array; `deliver-to-telegram.ts` reads it after `runAgentTurn()` returns and sends a dedicated notification (`toTelegramAutoRecordMessage()` in `telegram/render.ts`) with `[✏️ Editar] [↩︎ Deshacer]` buttons — `✏️ Editar` reuses the existing `eopen:0` callback format verbatim (the auto-recorded `PendingProposal.editable` is populated with the same category-shortlist shape a normal card carries, specifically so this works with no new callback format).

**Editing an already-auto-recorded transaction:** `applyProposalEdit` (`src/lib/agent/apply-proposal-edit.ts`) is extended, not forked — its guard now also accepts a proposal with `status: "approved"` when the action is in `REVERSIBLE_ACTIONS` and its params carry a `createdId` (exactly the auto-record case; a normal approved-and-non-reversible proposal, or one missing `createdId`, is still rejected). In that branch, after the usual params/editable mutation, it additionally calls a new `updateTransactionCategory()` (`src/lib/actions/transactions.ts`) to patch the **already-created** live `Transaction` row — unlike a pending proposal, where an edit only ever touches the draft, here the write already happened. Kept as one function (rather than a parallel edit path) so the Telegram `✏️`/`eopen`/`e:`/`eback` handlers in `route.ts` need zero new branching — they already just call `applyProposalEdit` by proposalId.

**Learning from corrections:** kept deliberately lightweight per the handoff's "genuinely optional/best-effort" framing — `resolveAddTransaction` stores a `hadCounterpartyMatch: boolean` marker in `params` (not rendered on the card) whenever a counterparty was extracted; `resolveProposal` (`execute-proposal.ts`) checks it after a normal approve and, when `false` (a counterparty was present but matched no rule at all — not merely "matched but wasn't auto-recorded"), returns a `learnRuleNudge` string. The Telegram route sends it as a plain follow-up chat message rather than a second interactive pre-filled card: the user can just tell the agent "sí, recuérdalo" in the next turn, and the model already has `propose_create_counterparty_rule` and `get_categories` available to build that rule conversationally. This is a deliberate simplification of the handoff's literal "emit a pre-filled propose_create_counterparty_rule card automatically" — flagged as a follow-up if Daniel wants the fully automatic pre-filled card instead of a suggested-reply nudge.

**Why this is a justified, narrow exception to propose-then-confirm:** mirrors ADR-027's framing for the account-tools exception — the rule being acted on is the *user's own* prior mapping (not a new inference), the action is fully reversible with one tap, and the user is notified immediately with the specifics (amount, category, wallet, which rule fired). Unlike a blind auto-apply, nothing happens the user didn't already configure, and undo/edit cost nothing extra to build because it rides the same `PendingProposal` + `REVERSIBLE_ACTIONS` infrastructure every other reversible proposal already uses — an approved-status row doesn't care how it got approved.

**Prompt updates (`prompt.ts`):** added the rule that a transfer to a named account is a payment, not a self-transfer between the user's own `SavingsAccount`s, and that counterparty fields should be extracted and passed to `propose_add_transaction` — the model does **not** need to call `get_counterparty_rules` itself before proposing a transaction (rule matching is transparent/automatic inside the resolver); that read tool remains for managing rules and answering "what rules do I have."

---

## ADR-034 — Batch card-statement ingestion from a screenshot (image input + multi-item proposal)

**Context:** Daniel pays most things with a credit card (for the card benefits) and sets aside the corresponding cash in a Bancolombia "pocket" to pay the card later. Every few days he screenshots the card app; today a Shortcut manually replays each row into MoneyLover. This ADR covers the whole feature end-to-end — both the image-ingestion plumbing (delivered first, deliberately undocumented until now — see `.scratch/card-screenshot-image-ingestion.md`) and the batch-proposal/rendering/approve/undo pass that gives it a user-visible capability. **No schema change anywhere in this feature** — `PendingProposal.params` and `.editable` were already `Json` columns; the batch shape nests inside `params.batch`.

**Image input (Telegram only):** the webhook (`src/app/api/telegram/route.ts`) gains a `message.photo` dispatch branch alongside text and `callback_query`. It resolves the **largest** `PhotoSize` (Telegram always orders smallest→largest), fetches the file via `getFile(file_id)` → `file_path` → `downloadFile()` (a second, separate file-host URL — new helpers in `src/lib/telegram/api.ts`), and hands the base64 bytes to `runImageTurnAndDeliverToTelegram()` (`src/lib/agent/deliver-to-telegram.ts`). `runAgentTurn()`'s `messages` param is widened from a hard-coded `string` content to the Anthropic SDK's own `MessageParam["content"]` union (`string | ContentBlockParam[]`) — purely additive, every existing string-only call site (web, the old Telegram text path, `/api/ingest`) keeps compiling unchanged. Only the **live incoming message** ever carries an image content block; every history row loaded from `ChatMessage` stays a plain string, and the image itself is never persisted — a fixed placeholder (`"📸 [foto de tarjeta recibida]"`) is saved instead, so `ChatMessage.content` never needs to become anything but a plain `String` column. A `"📸 Leyendo el pantallazo…"` echo fires before the turn runs, mirroring the shortcut-ingest echo (ADR-029).

**The batch proposal tool:** `propose_add_transactions_batch({ items: [{vendor, amount, date?, appCategoryName?, scratched?}], cardLabel? })` — registered in `TOOLS` (`tools.ts`), `PROPOSAL_ACTIONS` (`actions.ts`), and `RESOLVER_REGISTRY` (`proposals/index.ts`) exactly like every other three-place proposal tool registration. `amount` is always a positive magnitude in the tool schema — card purchases are always expenses, so both the resolver's display and the executor's write negate it; the model never sends a signed amount here (unlike `propose_add_transaction`). `scratched` is the model's own best-effort vision judgment of a crossed-out row; the resolver does zero server-side image analysis, it only maps `included = !scratched`.

**Resolution (`src/lib/agent/proposals/transactions-batch.ts`):** for each item, a `CounterpartyRule` lookup by vendor (`matchCounterpartyRule({ merchant: vendor, direction: "EXPENSE" })` — card purchases are never income) supplies `appCategoryId` when it matches; otherwise the model's own per-row `appCategoryName` guess (its general knowledge of the vendor, e.g. "Rappi" → Going Out) is resolved the exact same way `resolveAddTransaction`'s card resolves its guess (`resolveCategoryGuess`/`buildCategoryShortlist`, exported from `proposals/transactions.ts` for this reuse); if neither a rule matches nor the model offered a usable guess, it falls back to `resolveCategoryGuess`'s no-name default (`categories[0]`, alphabetical). Reconcile note: `appCategoryName` was added after the initial ship — the first version always passed `undefined` here, so every screenshot row with no matching rule silently landed on whichever `AppCategory` sorted first alphabetically (in practice "Bills & Utilities"), regardless of vendor. **Only the rule's `appCategoryId` is borrowed, never its `wallet`** — every included row's wallet is the batch-level `cardLabel` instead, a deliberate divergence from ADR-033's single-transaction auto-record flow (which uses the rule's wallet). This is the whole point of a *batch*: all these purchases came from one card, so the card is the one wallet value that applies uniformly. `cardLabel` defaults to the model's guess (or a generic label) and its editable shortlist reuses the existing Installments-module `CreditCard.name` list via `getCardSummaries()` when any cards exist, degrading to just the default label + a synthetic `"Otra…"` when none do (no new Wallet/Card entity — mirrors the category shortlist's degrade pattern). The whole `BatchDescriptor` (`cardLabel`, `items[]`, `categoryOptions`, `cardLabelOptions`) is nested under `params.batch` — every field a Telegram/web callback needs to answer from a plain `PendingProposal` read, no agent re-run, the same design principle ADR-031's `editable` established. `editable` itself was NOT repurposed for this: its single-field/single-`selectedId` shape doesn't fit "many items, each with its own category id."

**No auto-record for batches — a deliberate difference from ADR-033.** A matched counterparty rule only supplies a category default here; it never triggers the ADR-033 auto-record short-circuit. Every batch, matched-by-rule or not, still goes through the review card. The reasons: (1) a batch is inherently multi-item and the user hasn't seen ANY of the rows yet (unlike a single bank notification, which is self-contained), so silently writing N unreviewed transactions is a materially bigger blind commit than one; (2) scratch-out detection is best-effort vision, not a guarantee — the review step is exactly where a wrong pre-exclusion or wrong inclusion gets caught before anything is written; (3) the "move to pocket" total is the whole point of the feature and needs the user's eyes on the final included set before it's meaningful.

**Rendering (`src/lib/telegram/render.ts`):** `toTelegramBatchMessage()` — a numbered list (`✓`/`✕ (tachado)` marker + `⚠︎` when `scratchDetected`), a footer (`Incluidas: N · Total: $X`), and a keyboard of `[{idx} ✓/✕] [{idx} ✏️]` button pairs per item (capped at 30 rows — Telegram allows ~100 buttons total and 2/item is comfortable rows to that point; beyond it, every item still renders in the text list, just without a button pair — a documented limitation, not a pagination system, per the handoff's explicit framing of long statements as a noted edge case, not a hard requirement), plus a `[💳 Tarjeta]` row and the reused `[✅ Aprobar N] [❌ Descartar]` row. `toTelegramBatchCategoryMessage()` / `toTelegramBatchCardLabelMessage()` are the option-picker views (one option per row, `✓` marks the current selection, back button), directly modeled on `toTelegramEditOptionsMessage()`'s shape rather than inventing a third near-identical renderer.

**Callback formats** (indices only, same 64-byte-budget discipline as ADR-031): `bt:{idx}` toggles inclusion, `be:{idx}` opens the category picker, `bs:{idx}:{optIdx}` applies a category, `bo` opens the card-label picker, `bc:{optIdx}` applies a card label, `bback` restores the default card view. All dispatched via a new `tryHandleBatchCallback()` in `src/app/api/telegram/route.ts`, mirroring `tryHandleEditCallback()`'s shape exactly, wired in alongside it in `handleCallbackQuery()`. Approve/Dismiss need **no new code** — the existing generic `${proposalId}:approve|dismiss` fallback already works, since `tryHandleBatchCallback` short-circuits (returns `true`) before that fallback runs, same pattern as the edit dispatcher.

**Shared mutation layer (`src/lib/agent/apply-batch-edit.ts`, new):** `toggleBatchItem`, `setBatchItemCategory`, `setBatchCardLabel` — each `(proposalId, ...)`, reading/writing `PendingProposal.params.batch`, returning a re-rendered `ProposalDescriptor` via `transactions-batch.ts`'s exported `buildBatchDisplay()` (so proposal-creation-time and every post-mutation re-render compute title/fields identically, one function, not two copies). Used **identically** by both the Telegram callbacks above and a new `POST /api/proposals/batch-edit` route (`{ proposalId, op: "toggle"|"setCategory"|"setCardLabel", itemIdx?, optionIdx? }`) — the web counterpart the following Frontend pass's `ActionCard` batch table consumes, mirroring `POST /api/proposals/edit`'s shape. This is the same "one shared function, two channel-specific callers" pattern ADR-031 established for `applyProposalEdit`.

**Threading `batch` onto the descriptor:** `ResolvedProposal` doesn't gain a new top-level `batch` field — the resolver nests it under `params.batch`, and `processProposalToolBlock` (`run-agent-turn.ts`) reads `finalParams.batch` and threads it onto both the persisted `PendingProposal.params` (already there, since `finalParams` IS `params`) and the returned `ProposalDescriptor.batch`, alongside the existing `editable`/`autoRecorded` checks — additive, no rewrite of that function's shape.

**Approve → create + total (`actions.ts`):** `executeAddTransactionsBatch` reads `params.batch` **as it stands at approve time** — after whatever toggles/edits the user made via the callbacks above, not the original tool-call input — filters to `included` items, and calls `createTransaction({ amount: -Math.abs(item.amount), date: item.date ?? today, appCategoryId: item.appCategoryId, wallet: batch.cardLabel, note: item.vendor })` once per included row. Returns `{ createdIds, count, total, message }`, where `message` is the required reply copy: `"✅ Agregadas {count} · Total {formatCOP(total)} · mueve {formatCOP(total)} a tu pocket de Bancolombia."` No pocket entity is created or modeled anywhere — the message is purely informational text telling Daniel how much to move himself.

**The generic `message` escape hatch (`execute-proposal.ts`):** prior to this ADR, `resolveProposal()` always replied `"Approved"` on success, with one existing bolt-on special case (`learnRuleNudge`, ADR-033, a separate field). Rather than adding a second `if (action === "propose_add_transactions_batch")` branch (which would make a THIRD special case and start to smell), `resolveProposal`'s approve-dispatch step (factored into a new `executeApprovedAction()` helper, incidentally also fixing a cognitive-complexity budget trip) now treats `message` in an action's `execute()`-returned extra-fields object as a generic override for the default `"Approved"` string. `message` is stripped before the rest of the extra fields are persisted onto `PendingProposal.params` — it's reply text, not proposal state; undo/display never need it back. `propose_add_transaction`'s existing `learnRuleNudge` behavior is completely unaffected — it's a different, additional field, checked independently.

**Surfacing that message on Telegram (`handleResolveCallback`, `route.ts`):** `resolveProposal()`'s returned `message` was, until a reconcile pass over this same ADR, only ever passed to `answerCallbackQuery` — Telegram's ephemeral toast, auto-dismissed after a few seconds. For the batch's rich summary (count/total/pocket reminder), that meant the one piece of information Daniel actually needs to act on (how much to move to the Bancolombia pocket) was never persistent or referable. `handleResolveCallback` now also uses `result.message` as the persistent edited-message text whenever it isn't the generic `"Approved"` default (via a small `approvedMessageText()` helper), falling back to `"✅ Approved"` for every other action — zero change to any non-batch proposal's Telegram UX.

**Undo:** `undoAddTransactionsBatch` loops `deleteTransaction()` over every id in `createdIds`. Because `propose_add_transactions_batch` is registered with an `undo` function, `REVERSIBLE_ACTIONS` picks it up automatically (ADR-026) — `propose_undo_last` reverses the whole batch with no extra registration.

**Prompt updates (`prompt.ts`):** a new paragraph, styled after the existing bank-message paragraph, instructing that a credit-card statement/screenshot (as opposed to a single bank notification) means extract every row, mark best-effort scratched rows, emit exactly one `propose_add_transactions_batch` call, no per-row clarifying questions, and that card purchases are always expenses (positive magnitude for this tool, not signed).

**Docs:** `docs/agent.md` gets a `propose_add_transactions_batch` row in §4.2 and a new §5h explaining the "no auto-record for batches," "wallet = cardLabel not rule's wallet," and "approve reads current, not original, state" rules (the three places this feature diverges from precedent someone reading only §5f/§5g might assume). `docs/modules.md` documents the new resolver file, `apply-batch-edit.ts`, the `actions.ts`/`tools.ts`/`render.ts`/`run-agent-turn.ts`/`execute-proposal.ts` additions, and the new `batch-edit` route. This ADR folds in Part 1's image-ingestion pieces (deliberately left undocumented in `decisions.md` when Part 1 alone shipped, per its own follow-up note) since neither half was a complete, user-visible capability on its own.

**Why one ADR for both parts:** Part 1 (image ingestion) had no user-visible capability by itself — nothing consumed the image beyond a plain vision reply. Splitting the record across two ADRs would describe a capability that only exists once both halves are read together; one ADR describing the complete, working feature is more honest about what actually shipped and when.

---

## ADR-035 — Transaction ledger view + edit/delete; editing a MoneyLover row detaches it to MANUAL

**Decision:** A new query, `getTransactionList(month, year, groupBy, filters)` (`src/lib/queries/transactions.ts`), gives the expenses module a granular, MoneyLover-style ledger — the day-by-day/category/wallet view alongside the existing budget-vs-actual analysis (`getMonthlyAnalysis`). It selects transactions the same date-range-scoped way as `getMonthlyAnalysis` (`getFinancialPeriodBounds`, ADR-030) and resolves each transaction's category with the same rule (`appCategoryId ?? moneyLoverCategory?.mapping?.appCategoryId`), then groups the resolved rows by `day` (newest-first, one bucket per calendar day), `category`, or `wallet` (both sorted by `|subtotal|` descending), applying `category`/`wallet`/`type`/`search` filters before grouping. Two figures are deliberately **not** filter-aware: `monthTotalExpense`/`monthTotalIncome` are always computed from the full month's transactions, so the ledger's header band stays numerically consistent with `getMonthlyAnalysis` for the same month no matter what the user has currently filtered the list down to — this is what lets the two views agree by construction rather than by coincidence. `categorySummary`, by contrast, **is** affected by active filters — it reports on what the user is currently looking at, not the whole month, and this asymmetry is intentional: one figure is a stable KPI, the other is a live view of the current selection. `search` matches only against `note` — the one vendor-ish free-text field both MANUAL and MoneyLover rows carry; `moneyLoverCategory.name` is taxonomy, already reachable through the `category` filter, so folding it into `search` too would just be a second way to do the same narrowing. Day-group labels use a hand-assembled Spanish short format ("Mié 8 jul") rather than `Intl`'s default es-CO output, which inserts `", "` / `" de "` separators the design didn't ask for.

**The action:** `updateTransaction(id, { amount?, date?, appCategoryId?, wallet?, note? })` (`src/lib/actions/transactions.ts`) is a general partial-update, extending the file that already has `createTransaction`/`deleteTransaction`/`updateTransactionCategory` (ADR-030/033). **Detach-on-edit rule:** if the row being edited currently has `source === MONEYLOVER`, the same `db.transaction.update` call also sets `source: MANUAL`, `batchId: null`, `moneyLoverCategoryId: null` — the user's edit becomes authoritative, and a future re-import of that month can't silently overwrite it, because the existing import dedup (ADR-030: MoneyLover rows are skipped as duplicates when a MANUAL row matches on the same day + exact amount) now correctly treats this row as already-captured. If the caller's edit doesn't include a new `appCategoryId`, a detaching row keeps its current effective category (resolved via the same ADR-030 rule, read directly off the row) instead of silently going uncategorized. In the edge case where neither a direct category nor a mapping resolves (an uncategorized MoneyLover row being edited), the detached MANUAL row is left with `appCategoryId: null` — the schema already permits this (`appCategoryId` is nullable), so no error is raised for what's a pre-existing data-quality gap, not a new one this feature introduces. `deleteTransaction` (already existing) is wired to the Ledger's row-delete control unchanged — its `revalidateAll()` scope (`/expenses`, `/overview`, `/trends`) already covers what the Ledger needs.

**Why:** The existing `getMonthlyAnalysis` view answers "how am I doing against budget this month" but has no row-level surface — seeing/fixing an individual transaction meant going back into MoneyLover itself. A ledger view closes that gap without inventing a second data model or a second category-resolution rule; it's the same transactions, the same date-range selection, the same resolution rule, just grouped and filtered differently. The detach-on-edit rule is the ADR-031/033 "editable, reversible, authoritative" philosophy applied to a plain in-app edit: rather than inventing a second dedup mechanism for "this row was manually corrected, don't re-import over it," it reuses the exact mechanism ADR-030 already built for bot-captured MANUAL rows — a MoneyLover row a human corrected is, from that point on, indistinguishable from one the bot captured live, which is exactly the desired behavior.

## ADR-036 — Wallets: a partition inside `SavingsAccount` (unified Account→Wallet model)

**Status:** accepted, pending implementation (Milestone C1 — see `.handoff/wallets-model/HANDOFF.md`). **Supersedes** the ADR-014-era assumption (recorded in `docs/backlog.md`) that wallets would be a *distinct* entity from the Loans-module `SavingsAccount`.

**Decision:** The MoneyLover-parity "wallet" is modeled as a new `Wallet` entity that is a **partition inside** an existing `SavingsAccount`, not a parallel structure. `SavingsAccount` keeps its name but becomes the **institution** (Bancolombia, Nu, Rappi, Protección); a `Wallet` is an **envelope partition** of that institution's balance. An institution with no split has exactly one (default) wallet; Bancolombia splits into three — `debit/daily`, `savings`, `investments`. `Transaction` gains a nullable `walletId` (FK → `Wallet`) so every transaction attaches to a partition; the legacy `Transaction.wallet` **string** column is retained during C1 as a fallback + audit trail. `SavingsAccount` gains `savingsWalletId` (target wallet for account-level loan/vault/transfer/adjustment flows) and `defaultWalletId` (default wallet for ambient transactions whose label only names the institution); for a single-wallet account both point at the sole wallet. Because savings-membership is now per-partition, the account-level `includeInAvailable` flag **moves down to `Wallet`** and is joined by a second wallet flag, `isSavings`. The two flags are orthogonal: `isSavings` gates whether a wallet is part of the savings/Loans surface at all (the `debit/daily` spending wallet = `false`), and `includeInAvailable` gates whether — *within* savings — it counts as liquid (`Protección` pension and `investments` = `false`, exactly as `Protección`'s account-level flag did before). A wallet counts toward the liquidity KPI iff `isSavings && includeInAvailable`.

**The surfaces:** balance is computed once, then two views take different subsets of the same per-wallet numbers. **Home/Overview** shows every wallet and a grand total `Σ all wallet.balance`, which equals the real bank balance across institutions. **Loans** shows the savings figure `Σ wallet.balance WHERE isSavings` (the savings partition — *not* the whole Bancolombia account, and *not* the `debit/daily` wallet), and derives `available` from `Σ wallet.balance WHERE isSavings && includeInAvailable`. `totalSavings = available + inLoans` and `liquidityRatio = available / totalSavings` keep their ADR-021 formulas; only the balance derivation inside `getLoansOverview` changes (account-level reduce → per-wallet reduce gated by the two flags). This is what makes the hard requirement "the savings wallet stays in sync with the Loans total" true *by construction* — the two numbers are the same rows summed once, with no second system to hand-sync or drift.

**Why:** The user's three stated requirements — per-wallet balances plus a grand total equal to the real bank balance; the savings wallet staying in sync with the Loans `SavingsAccount` total; and categories on savings movements — all point the same way: one account model, not two kept in sync by hand. Unifying makes the sync automatic (same computation) and makes categories on savings movements fall out for free (a savings movement becomes a categorized `Transaction` on the savings wallet — C2). Modeling the wallet as a child of `SavingsAccount` (rather than a rename or a parallel table) preserves every existing Loans/vault/installment relation while adding the finer grain the dashboard needs. The earlier "distinct" decision (ADR-014) was made before the sync + categories requirements existed; those requirements override it, which is why this ADR supersedes it. A full rename of `SavingsAccount` → `Account` is deliberately deferred to a later cleanup PR to keep C1's diff bounded.

## ADR-037 — Transactions move balances via an opening-balance epoch (refines ADR-030)

**Status:** accepted, pending implementation (Milestone C1 — see `.handoff/wallets-model/HANDOFF.md`). **Refines/partially reverses** ADR-030's "manual/bot transactions are an expense record only, with no balance coupling."

**Decision:** For the wallet feature, transactions now **do** move balances — the deliberate reversal of ADR-030's decoupling — but through an **opening-balance epoch** so that historical MoneyLover imports cannot retroactively move current balances. Each `Wallet` carries `openingBalance` (its real balance at a cutoff) and `openingDate` (that cutoff). The balance is `openingBalance + Σ (flows dated on/after openingDate)`, where "flows" are signed transactions (income +, expense −) plus post-epoch loans given / loan payments / vault funding / (C3) transfers. The `date >= openingDate` guard applies to **every** flow term, not just transactions: `openingBalance` is set from today's already-computed `getLoansOverview` balance (which itself folds in every pre-epoch entry, transfer, loan, and vault move), so counting any pre-epoch flow a second time would double-count. At migration, `openingDate = migration day` and `openingBalance = the wallet's real current balance`, so `Σ post-epoch flows = 0` on day 0 and every per-wallet balance — and therefore the grand total — is continuous across the migration; balances then run forward with real spending, exactly as MoneyLover keeps a running balance from a starting point.

**One intended discontinuity — the liquidity KPI.** Per-wallet balances and the grand total are continuous at t=0, but `available` is **not** automatically continuous once Bancolombia is split. Today `available` sums the whole Bancolombia account (`includeInAvailable = true`), so it currently includes money that becomes the `debit/daily` and `investments` wallets; after the split those are excluded from `available` (via `isSavings = false` and `includeInAvailable = false` respectively), so `available` legitimately **drops** and the Health Score (ADR-011) / liquidity ratio move with it. This is the correct behavior — the user wants savings shown, not spending — and is documented here so it is not later mistaken for a regression. Concretely: while balances sit in the migration placeholder (whole Bancolombia balance parked in the *savings* wallet, nothing yet in `debit/daily` or `investments`), `available` is unchanged; the KPI shifts only when the real debit/investments splits are entered, which is exactly when it should. Tests assert grand-total and per-wallet continuity unconditionally, assert `available` continuity under the placeholder, and separately assert that applying the splits lowers `available` by exactly those two wallets' balances.

**Why:** Naively summing all historical transactions against a wallet would never reconcile to the bank — MoneyLover history is monthly, partial, and pre-dates the accounts — so a level (balance) can't be reconstructed purely from a flow log without an anchor. The `openingBalance`/`openingDate` epoch is that anchor, and pinning it to the migration day makes the reversal of ADR-030 safe: nothing that happened before the cutoff can move a current balance, the Health Score is continuous at t=0 (save for the intended KPI correction above), and only genuinely new activity moves the numbers. This keeps the ADR-030 dedup/backfill machinery intact for history while letting live capture finally drive real balances.

---

## ADR-038 — Category icon/color override (independent, nullable AppCategory fields)

**Decision:** `AppCategory` gains two independent, nullable fields — `icon` and `color` — added via migration `20260711144042_add_category_icon_color`. Null on either = auto-derive that value from the category name via `getCategoryStyle()` (`src/lib/category-style.ts`); a non-null value is an explicit override, set through the Settings → Categories icon/color picker UI and written via a dedicated `updateAppCategoryStyle(id, { icon?, color? })` server action (`src/lib/actions/categories.ts`), kept separate from the existing name-editing `updateAppCategory`. Both values are validated server-side against closed key registries — `CATEGORY_ICON_KEYS` / `CATEGORY_COLOR_KEYS` in `src/lib/category-keys.ts` — since a Server Action is a public write path callable directly regardless of what the picker UI renders. `category-keys.ts` is a standalone, zero-dependency file (not inside `actions/` or a component) specifically so it can be imported by both the server action (validation) and `category-style.ts` (the presentational resolver, which pulls in Lucide icon components and Tailwind class strings) without the action layer needing any UI-layer dependency just to check a key is valid.

**Why:** Categories previously only ever displayed via a fixed name → style heuristic, with no way to correct a wrong guess or add visual distinction between similarly-named categories. Two independent nullable fields (rather than one combined "style" object) let icon and color each be reset back to auto independently, and the closed key-registry approach means an invalid/typo'd key can never reach the database regardless of entry point.

**Where used:** the transaction ledger row (`src/components/expenses/transaction-row.tsx`) renders the resolved icon and a colored pill per category.

---

## ADR-039 — Expenses page: Ledger default view, full-query preservation on nav, Analysis wallet filter, drop stale in-progress banner

**Decision:** Four related fixes to `src/app/(app)/expenses/page.tsx` and its client controls, all surfaced by the same underlying pattern (a nav control only knowing about its own field(s) and reconstructing the URL from scratch):

1. **Default view flipped.** `/expenses` with no `?view` param now shows the Ledger tab, not Analysis — `view = params.view === "analysis" ? "analysis" : "ledger"` (previously `=== "ledger" ? "ledger" : "analysis"`).
2. **Full query-string preservation.** `PeriodSelector` (month navigation) and `ViewTabs` (Analysis/Ledger switch) both now build their next URL through a shared `buildExpensesUrl(currentParams, overrides)` helper (`src/lib/build-expenses-url.ts`) — merge the full current query string with only the field(s) that control actually changes. Previously each control hardcoded just `month`/`year` (`PeriodSelector`) or `view` (`ViewTabs`), silently dropping every other param — `walletId`, `groupBy`, `category`, `type`, `search` — on every month change or tab switch.
3. **Analysis respects `walletId`.** `getMonthlyAnalysis(month, year, walletId?)` gained an optional `walletId` filter (applied to the `Transaction` `where` clause), and the Analysis tab now passes `params.walletId` through — matching the Ledger tab's existing wallet-filter behavior, and (combined with fix 2) surviving a tab switch instead of being dropped.
4. **Removed the stale "month in progress" banner.** The Analysis tab's amber "this month's data is partial — the import is still in progress" notice (driven by `getMonthlyAnalysis`'s `isInProgress` field) was deleted — no longer applicable now that the app is bot-primary/day-to-day capture (ADR-030) rather than a discrete end-of-month import cycle. The `isInProgress` field itself and the small "in progress" pill in `PeriodSelector` were left untouched (out of scope for this pass).

**Why:** A user testing the app found that changing months while viewing the Ledger silently kicked them back to Analysis, and that a wallet filter carried into the page (e.g. from an Overview deep link) wasn't respected once the Analysis tab was reached. Both trace to the same root cause — fixed once via a shared URL-building helper rather than patched per-control.

---

## ADR-040 — Wallet resolver: unresolved labels fall back to Bancolombia's default wallet (amends ADR-036/037)

**Decision:** `resolveWalletId()` / `buildWalletResolver()` (`src/lib/resolve-wallet.ts`) previously returned `null` when a label matched neither a `Wallet` name nor a `SavingsAccount` name at all. It now falls back one step further — to the primary account's (`"bancolombia"`, hardcoded by exact name, mirroring the C1 migration's own precedent of special-casing this account) `defaultWalletId` — before finally returning `null` (only if that account/wallet doesn't exist either). Exact wallet-name and exact account-name matches are completely unaffected and still take precedence over this fallback.

**Why:** A bot-captured transaction whose free-text wallet label was `"Debit"` (not an exact match for the real wallet name `debit/daily`) previously resolved to `walletId: null` — silently invisible to every wallet-scoped balance and filtered view, indistinguishable from the transaction simply not existing at all. Confirmed directly in production: a user report of "the transaction didn't get added" turned out to be a transaction that WAS created successfully, just unattributed to any wallet. Since the overwhelming majority of unresolved bot-guessed labels are day-to-day Bancolombia spending, falling back to its default wallet (rather than `null`) turns a silent, invisible mis-attribution into a visible, correctable one.

---

## ADR-041 — iOS home-screen app support (standalone mode)

**Decision:** `src/app/layout.tsx`'s `metadata` export gains `appleWebApp: { capable: true, title: "Finance Lab", statusBarStyle: "black-translucent" }`; a new sibling `viewport` export (`Viewport` type) carries `themeColor: "#1a2030"` (`themeColor` moved out of `metadata` into a dedicated `viewport`/`generateViewport` export as of Next 14 — leaving it on `metadata` is deprecated and silently ignored). A new `src/app/manifest.ts` (Next's `MetadataRoute.Manifest` file convention) serves `/manifest.webmanifest` with `display: "standalone"`. A new `src/app/apple-icon.tsx` generates a 180×180 PNG home-screen icon via `next/og`'s `ImageResponse`, re-rendering the existing `icon.svg` brand mark as an embedded base64 data-URI `<img>` (Satori — the renderer behind `ImageResponse` — doesn't reliably render arbitrary inline SVG shapes like `<polyline>`/`<circle>`, but does render an `<img src="data:image/svg+xml;base64,...">`).

**Why:** Saving the app to an iOS home screen via Safari's "Add to Home Screen" opened it inside Safari's own browser chrome (address bar, share/back buttons) rather than as a standalone app — none of the Apple-specific meta tags, a web manifest, or a dedicated home-screen icon existed before this.

**Caveat:** iOS decides standalone-vs-bookmark mode at the moment a home-screen icon is saved, not at load time — an icon saved before this change keeps opening inside Safari's chrome regardless of any later deploy. Existing home-screen icons must be deleted and re-added from Safari to pick up standalone mode.

---

## ADR-042 — Agent: guard against phantom "drafted for approval" replies with no real proposal

**Decision:** The tool-use loop (`run-agent-turn.ts`) can end a turn on plain text (`stop_reason: "end_turn"`, no `tool_use` block at all) while the model's own reply text still uses action-claiming language — "Drafted for your approval... [Proposed: ... awaiting your approval]" — picked up from its own prior turns in `ChatMessage` history. Nothing previously distinguished that from a real, `PendingProposal`-backed proposal. Two fixes, layered:
1. `prompt.ts` now explicitly forbids saying "drafted for your approval," or any drafted/proposed/recorded language, unless a `propose_*` tool was actually called in that same turn.
2. A deterministic backstop that doesn't rely on the model complying with (1): `isUnbackedProposalClaim(text, actionsTakenCount)` (`run-agent-turn.ts`) checks the final reply text against a regex matching exactly this failure's phrasing (`/drafted for your approval|awaiting your approval|proposed:/i`). If it matches AND zero proposals/auto-records were actually produced that turn, the reply is replaced with an honest failure message ("Something went wrong drafting that — nothing was recorded. Please try again.") before it is returned or persisted to `ChatMessage`.

**Why:** Confirmed via two real production incidents in a single session — a user sent a transaction-logging message and (separately) a forwarded bank SMS; both produced a confident "Drafted for your approval ✅" reply, and both had **zero** `PendingProposal` rows in the database. The user believed both were recorded; only one was, after a resend. A DB-write failure would have thrown and produced the loop's existing generic "Something went wrong" fallback instead of a confident success message — the only explanation consistent with the evidence is the model narrating an action it never actually took. `isUnbackedProposalClaim` is a plain text-pattern check on the turn's actual output, not a trust-the-model mechanism, so it catches the failure mode even if the prompt fix in (1) isn't 100% effective.

---

## ADR-043 — Opt-in "Signal" theme via CSS-variable layering + deployment-level `THEME_FAMILY` switch

**Decision:** A second design language ("Signal" — deep-slate background, single teal accent, tighter neutrals) is available as a sibling to the existing light/dark theme, without forking any component. `src/app/globals.css` gained two more CSS-variable blocks alongside the existing `:root` (light) / `.dark` (dark) pair: `.signal` (light-Signal) and `.dark.signal` (dark-Signal — two classes so it naturally out-specifies plain `.dark` regardless of source order). A new `signal:` Tailwind custom variant (`@custom-variant signal (&:is(.signal *));`) mirrors the existing `dark:` variant. `src/app/layout.tsx` reads a server-only `THEME_FAMILY` env var once per render and adds a `signal` class to `<html>` alongside the existing per-user `theme` cookie class (`light`/`dark`) — the two are fully independent: `THEME_FAMILY` is a deployment-level "skin" choice (set once via env, not user-togglable, no in-app control), while the theme cookie remains the existing per-user light/dark preference, unaffected by this change.

**Why:** The alternative — forking every dashboard into Signal-specific components — was estimated at a multi-day effort spanning 5+ dashboards (icon-dot severity pills, zebra table striping, a promoted hero KPI card, each touching every affected component). Building Signal as CSS-variable overrides plus a handful of theme-inert markup additions (see ADR-044) lets both themes stay live and switchable at runtime without duplicating a single component tree — new components inherit both themes automatically as long as they use the semantic tokens (`bg-card`, `text-primary`, etc.) rather than hardcoded colors.

**Token values:** Signal's colors are kept as plain hex/rgb rather than oklch (unlike the two default-theme blocks) — the dark-Signal values are copied verbatim from the design handoff (`.handoff/signal-theme/*.dc.html`) to avoid introducing color drift through a manual oklch conversion; light-Signal was extrapolated from dark-Signal using Tailwind's canonical 400↔600 accent-pairing convention (a lighter/higher-L accent in dark mode, a darker one in light mode for contrast against a white surface) — the same relationship the default theme's own oklch light/dark pair already follows.

**New `--unplanned` token:** Signal gives the "Unplanned" category severity its own indigo/purple, distinct from "Issue"'s warning-amber — the default theme previously reused `--warning` for both. A new `--unplanned` CSS variable was added to all four blocks; in the two default-theme blocks it's set equal to `--warning` (zero visual change there), and only Signal's two blocks give it a distinct value.

**How to enable:** Set `THEME_FAMILY=signal` in the deployment environment (or a local, gitignored `.env.local`) and restart the server.

---

## ADR-044 — Redesign pass: click-to-filter cards, collapsible-by-default sections, compressed-overspend progress bars (Loans/Expenses/Installments)

**Decision:** Three handoff-mock-driven redesign commits (Loans debtors, Installments credit cards, Expenses analysis + mobile ledger) introduced a few interaction/visual conventions likely to recur elsewhere in the app:

1. **A card becomes its own click target for same-page filtering**, replacing a separate trailing "Filter" button. `BudgetGroupCard` (the Fixed/Variable donut cards in `components/expenses/analysis-dashboard.tsx`) is now itself a `<Link>` — clicking it (or clicking it again while active) toggles the `?groupFilter=` query param that narrows the category table below. The donut ring's color also stopped encoding "which group" (previously a hardcoded blue/violet per card) and now encodes "over/under budget" (`stroke-destructive` past 100%, `stroke-primary` otherwise) — a more useful signal than group identity, which the pill label already conveys.
2. **Collapsible-by-default sections, keyed to whether they currently need attention.** Loans' debtor cards (`components/loans/debtors-section.tsx`) now use the shared `Collapsible` primitive, expanded by default only when `totalOwed > 0`; a fully settled debtor starts collapsed. A global "Show settled" toggle (Loans) replaces the previous per-debtor destructive "Clear settled" delete action — settled loans are hidden by default across every debtor and revealed all at once; nothing is deleted anymore (the `deleteSettledLoans` server action was removed as now-unused). The Expenses mobile ledger filters (`components/expenses/ledger-controls.tsx`) similarly collapse behind a single "Filters" trigger on narrow viewports instead of four always-visible stacked selects; desktop is unaffected.
3. **A shared `BudgetProgressBar` (`src/components/expenses/budget-progress-bar.tsx`)** replaces two independently-duplicated progress-bar implementations. A bar simply clamped at 100% makes 103% and 300% look visually identical; instead, 0–100% maps linearly to the first 70% of the track, and overage beyond 100% compresses logarithmically into the remaining 30%, with a tick mark at the 70% position showing where "100% of budget" sits. Used by both the Top Issues panel and the category breakdown table. `CircularProgress`'s center label (the Fixed/Variable donut rings) was also fixed to show the *true*, uncapped percentage even though the ring shape itself still visually caps at a full circle — previously a category at 300% of budget silently displayed "100%" in the ring.

**Why:** All three came out of the same handoff-mock review pass and share a common thread — surface the signal that actually matters (health/severity) rather than a static identity marker (which group, a delete action), and don't let a UI element flatline once a value exceeds its "normal" range. Bundled into one ADR rather than three because they're tightly coupled (same commits, same review pass) and none is architecturally significant enough alone to warrant its own entry.

**Also in this pass (smaller, no dedicated ADR):** Installments' `CreditCardTile` dropped its inline Edit/Delete buttons (the "Manage cards" dialog already owns both); `PayButton` now renders both paid/unpaid states through the same `Button` component instead of falling back to an unstyled bare `<button>` when paid; the credit-card carousel's prev/next arrow controls were removed (swipe/scroll remains); a floating-point precision bug in stored EA→monthly interest-rate conversions was fixed at both the write path (`installment-form.tsx`) and the display path (`all-installments-table.tsx`) — existing DB rows written before this fix still hold the noisy raw value (see `docs/backlog.md`).

**Also promoted in this pass:** Net Worth (Loans KPI strip) and Savings Rate (Expenses KPI strip) were each pulled out of their flat KPI grid into a first-position, larger-text "hero" card — under the default theme this renders identically to a normal KPI card (same border/background), just reordered and bigger; under Signal it additionally gets a gradient glow (ADR-043).

---

## ADR-045 — Vault contributions can fund from a specific wallet + category via a real linked Transaction

**Decision:** `addVaultEntry()` (`src/lib/actions/vaults.ts`) gained a second funding path alongside the existing `sourceAccountId`-only (notional/earmark) one. When called with both `walletId` and `appCategoryId` (and `amount > 0`), it creates a real, categorized `Transaction` (negative amount, `source: MANUAL`, wallet = the chosen wallet, note defaults to `"Moved to vault: {vaultName}"` when left blank) alongside the `VaultEntry`, linked via a new `VaultEntry.transactionId` (`String? @unique`) FK. `sourceAccountId`/`sourceWalletId` are still populated in this path too (derived from the chosen wallet), so the entry still reads as "sourced" either way — `transactionId` is the finer-grained marker distinguishing "money left through a real, categorized ledger transaction" from "money left through the earmark-only adjustment." `deleteVaultEntry()` now cascades: deleting an entry with a `transactionId` also deletes the linked `Transaction` (both inside one `db.$transaction`) — otherwise the wallet balance would stay short the amount with no vault still claiming it.

**Why:** The prior notional/earmark-only model (ADR-021) treats a sourced contribution as an out-of-band balance adjustment — correct for "this money is set aside," but it never appears as a real expense line in the Expenses ledger, so a vault-funding contribution (e.g. moving money to a "car repair" vault) couldn't also be categorized/reported on like any other spend. Creating a real `Transaction` makes vault funding show up in normal expense analysis (category totals, ledger search) exactly like any other categorized outflow, while still reducing the funding wallet's balance — just through the ordinary transaction sum instead of a separate earmark subtraction.

**Double-counting guard:** `wallet-balance-utils.ts`'s `vaultEntriesFunded` "earmarked out" term now explicitly excludes any `VaultEntry` with a `transactionId` set (`!v.transactionId`) — that money is already reflected in the wallet's own `transactions` sum, so counting it again in the earmark term would double-subtract it.

**Two funding paths, same entity:** `sourceAccountId` alone (no `walletId` + `appCategoryId`) remains the legacy/notional path — no `Transaction` is created, `sourceWalletId` defaults to the source account's `savingsWalletId`, and the money is subtracted only via the earmark term. Withdrawals never create a `Transaction` (a vault paying out is a `VaultEntry` accounting event, not a categorized expense).

---

## ADR-046 — Wallet-to-wallet transfers as a paired MANUAL Transaction, not a new ledger

**Decision:** `AddTransactionRow`'s Expense/Income toggle gained a third option, Transfer, alongside a `createWalletTransfer()` server action (`src/lib/actions/transactions.ts`). Rather than model a transfer as its own entity, it's just two ordinary `Transaction` rows created together: a negative "Outgoing Transfer" leg in the From wallet and a positive "Incoming Transfer" leg in the To wallet, both `source: MANUAL`. The two categories are seeded once (migration `add_wallet_transfers`, fixed ids `cat_transferout`/`cat_transferin`) with `AppCategory.isTransfer: true` — never user-created, and `getCategories()` still returns them (needed so `transaction-row.tsx`'s edit form doesn't fall through to "Sin categoría" and silently clear a transfer row's category on save) but `AddTransactionRow`'s own Expense/Income category picker filters them out client-side, so they're never a manual pick.

Both legs also get `Transaction.isTransfer: true` and share a `Transaction.transferPairId` (a plain correlation string, not a relation) written at creation time. `deleteTransaction()` looks up `transferPairId` first — if set, it `deleteMany`s the whole pair instead of the single row, so a transfer can never be left half-applied (money vanished from one wallet, never arrived in the other). `transaction-row.tsx`'s delete-confirm dialog shows a transfer-specific warning ("Both the outgoing and incoming legs will be removed") before this happens.

**Analysis exclusion:** `isTransfer: true` transactions are excluded from every income/expense/budget rollup — `getMonthlyAnalysis` (both the transaction `where` and the `appCategory` fetch), the ledger's `getTransactionList` `monthTotalIncome`/`monthTotalExpense` (the raw list itself still shows them), and `trends.ts`'s multi-month chart. A wallet-to-wallet transfer is neither real income nor real spending — without this, moving money between wallets would inflate Income and Expenses by the same amount (net-zero on Savings Rate, but visibly wrong on the KPI cards) and could spuriously flag as "Unplanned" spend in Top Offenders since the transfer categories carry no budget.

**Why not a real linked-entity/relation:** A dedicated join model (mirroring `VaultEntry.transactionId`, ADR-045) was considered, but a transfer's two sides are symmetric (unlike a vault entry's one-directional "this transaction funded that vault"), so a plain shared string correlation key is simpler than a self-referential FK pair and avoids Prisma's awkward one-to-one self-relation modeling. `From wallet` reuses the existing single-wallet form field (`values.walletId`, the same one Expense/Income already default from `?walletId=`) rather than a separate `fromWalletId` — no new "which wallet is this dialog scoped to" concept needed.

---

## ADR-047 — Forecast pacing reads the period's logged transactions, not an IN_PROGRESS import

**Context:** ADR-024 gated pacing mode on an `IN_PROGRESS` `ImportBatch` for the target month. MoneyLover import is now deprecated — transactions are logged directly (manual entry, Advisor, Telegram) — so that batch never exists and pacing never ran. Its output (`projectedVariableSpend`) was also never fed into `projectedSavingsRate`, so even when it ran the forecast ignored it.

**Decision:** `getForecast()` enters pacing mode when today falls inside the target financial period (`periodProgress()` over `getFinancialPeriodBounds()`). Spend so far is `getMonthlyAnalysis().variableActual` — date-range based, transfers excluded, so every transaction source counts. `blendPacedVariable()` mixes the linear extrapolation with the historical prediction using a weight equal to the share of the period elapsed (day 3/30 → 10% pace; day 27/30 → 90%), floored at what's already spent, replacing ADR-024's fixed 60/40 split. The blended variable total now drives `projectedSavingsRate` (and so `vsTarget` / `vsLastMonth`). Period length comes from the financial period, not the calendar month, so `FINANCIAL_MONTH_START_DAY` is respected.

**Why variable only:** fixed costs are front-loaded (rent lands in the first days), so extrapolating them linearly would wildly overstate the month; they stay on budget.

**Unchanged:** the result shape (`pacingMode`, `spentSoFar`, `projectedVariableSpend`, `daysElapsed`, `daysInMonth`) — `spentSoFar` is now variable spend specifically. The Overview `ForecastPanel` shows "Day N of M · $X variable spend so far" in pacing mode.

---

## ADR-048 — Unpaid fixed bills are "Pending" while the month is running

**Context:** `classifyCategory` flagged every FIXED category with $0 spent as `Issue` + "Unpaid". Fixed bills (rent, gym, phone, family support) are paid at different points during the month, so on day 10 five of them showed as issues, filling "Top Issues" with bills that simply weren't due yet.

**Decision:** `CategorySeverity` gains `"Pending"`. While the financial period is still open (`now < end` of `getFinancialPeriodBounds`), a FIXED category with $0 spent is `Pending` + "Not paid yet". Once the period has ended it becomes `Issue` + "Unpaid" as before, so a bill that was genuinely missed is still flagged for past months. `Pending` is excluded from `topOffenders`, maps to the `info` tone in `lib/status.ts`, and drives the Home/Analysis "N fixed bills not paid yet" card (`lib/home-insights.ts`).

## ADR-049 — Trends and Health Score pick months by calendar, not by import

**Context:** `getTrends` chose months with a FINAL `ImportBatch` (or manual-only months), and `getHealthScore` scored the latest FINAL batch. With MoneyLover retired this broke both: July was left out because a partial import had left it `IN_PROGRESS`, and the health score stayed on June because no new FINAL batch will ever be created.

**Decision:** Both work from the calendar of financial months (`lib/trend-utils.ts`). `getTrends(n)` returns the last `n` complete months; `getTrends(n, { includeCurrent: true })` also appends the running month flagged `inProgress`. The Trends page draws it as a draft and keeps it out of averages; forecast and the Advisor keep the default, so a half-month never lowers their baselines. Leading months with no transactions are trimmed and gaps in the middle stay. `getHealthScore` scores the last complete month and compares it with the month before. Liquidity is still point-in-time. The scoring rules moved to `lib/health-score-utils.ts`, and each metric now carries its value, target and scale for the meters.

## ADR-050 — Recurring expenses link a real category

**Context:** `RecurringExpense.category` was free text ("Vehicle, Taxes") while every other module uses `AppCategory`. It was never shown or used in calculations, so a label could not be grouped, styled or reported with the rest of the app.

**Decision:** Add a nullable `appCategoryId` (FK → `AppCategory`, `ON DELETE SET NULL`) and pick it in the form with the shared category picker. The old `category` text column stays as a legacy label: it is not modified or deleted. Migration `20261006120000_recurring_expense_category` backfills `appCategoryId` where the label matches a non-transfer category name, ignoring case and surrounding spaces. Unmatched labels stay unlinked, and the edit form shows "Was “<label>”. Pick a category to link it." The Advisor still sends a text category, and `createRecurringExpense` links it by the same name match. `scripts/recurring-category-dry-run.sql` previews the backfill read-only.

---

## ADR-051 — Agent history records system events, not assistant prose

**Context:** `ChatMessage` is the agent's only memory of past turns, and it was a lossy, mislabelled rendering of them. `tool_use` blocks were stripped on persistence; the proposal summary (`[Proposed: … — awaiting your approval]`) and the learn-rule nudge were written under `role: "assistant"` as though the model had authored them; approvals and dismissals were never persisted at all. Replayed next turn, the model read system text back as its own words and imitated it — emitting confident "drafted for your approval" prose with no `propose_*` tool call behind it. Three production incidents: 2026-07-17 (5 notifications matched an autoRecord rule, 2 wrote a `Transaction`), 2026-09-01 (a drafted card carried a model-paraphrased "💡 Want me to remember this?", which is system-only text and fires only after approval), 2026-09-02 (two `UBER*RIDES` ingests wrote nothing while reporting success). The 2026-09-02 pair was confirmed independently of the detection regex by turn latency — the successful turn took 11s (model → `tool_use` → resolver DB round-trips → model), the two failures 2.4s and 5s, i.e. a single model call returning text — and by zero `PendingProposal` rows that day. It does not take a saturated history window: only 6 `ChatMessage` rows existed across both days, so one polluted exemplar in the immediately preceding turn was enough, and trimming the window is not a mitigation.

**Decision:** `ChatMessage.role` gains a third value, `"event"` (plain `String` column — no migration; pre-existing rows stay `"assistant"` and age out of the 20-message window). Everything the *system* authored about a turn is written as an event row by `lib/agent/events.ts`, formatted `⟦event⟧ <name> k=v`: `proposal_created`, `proposal_approved`, `proposal_dismissed`, `auto_recorded`, `rule_offer`, `unbacked_claim`. The model's own text stays under `"assistant"`. On replay, event rows fold into the adjacent **user** turn (`toMessageParams`) — an event is an observation given *to* the model, and `"assistant"` is precisely the mislabel being fixed; merging rather than emitting consecutive user messages keeps the transcript alternating. `deduplicateHistory` preserves event turns (a run of them normally sits immediately before the live user message). `getMessages()` hides them from the web chat. `prompt.ts` states the rule to the model directly: an action exists only if an `⟦event⟧` line records it, and its own past replies are not evidence that anything was saved. `logEvent` never throws — the underlying action has already happened, so a failed log write must not surface as a failed approval.

`unbacked_claim` is the one event excluded from replay (`isReplayableEventContent`, filtered in both history loaders): it quotes the model's phantom prose verbatim for the audit trail, and feeding action-claiming text back as history is the defect itself. It is persisted rather than only logged because Vercel keeps runtime logs ~1h while detection latency here is hours — the user finds out when they next open Telegram — and because `runAgentTurn` swaps `fullText` for the failure string before `saveAssistantTurn` runs, so the 2026-09-02 phantom text is unrecoverable.

Two supporting changes. `tool_choice: {type:"any"}` on the **first** model call of a `shortcut` turn: that channel carries only machine-forwarded bank notifications, which this prompt already defines as self-contained and required to produce exactly one card, so a prose-only reply is never a valid outcome there. First call only — forcing every iteration makes `end_turn` unreachable. Not applied to `telegram` (free-form chat, where a question is a legitimate turn) nor to the image/batch path. And one forced-tool **retry** when the unbacked-claim backstop fires, rather than surfacing a failure the user cannot act on: ingested text arrives from an iPhone Shortcut, so "please try again" asks for a re-forward there is no easy way to perform. The retry is skipped when streaming (web chat), where the phantom text has already reached the client.

**Why not another regex:** ADR-042 answered this failure class with `isUnbackedProposalClaim`, a pattern match on the symptom phrasing. That regex and its auto-record sibling have each already needed narrowing after review found they also matched truthful text, and each new incident arrives in wording the previous pattern did not cover. Enumerating the phrasings of a symptom does not converge; this ADR fixes the input the model learns from instead. Both backstops are deliberately kept for now — removing them is a separate decision, and the evidence for it is not "zero `unbacked_claim` rows" (that only proves the regex matched nothing) but the phrasing-independent check the event log now makes possible: every `shortcut` user message must be followed by a `proposal_created` or `auto_recorded` event, and any that is not wrote nothing regardless of what it said.

**Amends ADR-027** (the combined text + proposal-summary assistant record): the ADR-027 guarantee — a turn whose only output is a proposal still threads into history — is unchanged, but it is now carried by the event row instead of prose appended to the assistant text. The web chat route, which had its own copy of that summary string, now shares `saveAssistantTurn`.

---

## ADR-052 — Bills are flagged budget items; a payment links to its item

**Context:** Paying the month's bills meant one manual transaction each. A "Pay bills" dialog (like Installments' Pay all) needs to know (1) which budget items are bills and (2) which of them are already paid this financial month. Paid status today is per category (ADR-048: a FIXED category with $0 spent is Pending), but a category can hold several bills (Services: phone, internet, electricity), and some bills are VARIABLE (electricity) so they never show as Pending at all.

**Decision 1 — `BudgetItem.isBill`.** A boolean column, not derived from `budgetType`. Migration `20261007120000_bill_payments` adds it with default `false` and backfills `true` for every FIXED item. The budget item form shows a "Monthly bill" `CheckField` that follows the type (Fixed → on, Variable → off) until the user ticks it themselves, so electricity can be a VARIABLE bill and a fixed non-bill (a savings transfer budgeted as fixed) can opt out. Kept separate from `budgetType` because they answer different questions: type drives budget analysis (fixed vs variable groups, ADR-048 severity); bill drives "does this get paid once a month".

**Decision 2 — `Transaction.budgetItemId`.** A nullable FK (`ON DELETE SET NULL`, indexed). Pay bills writes one expense per bill: its category, the bill's name as the note, the entered amount, `budgetItemId` set. A bill is **paid** in a financial month when (a) an expense dated in the period has its `budgetItemId` *and* the bill's category (a link left behind after the row was moved to another category doesn't count, so the edit paths don't need to clear it), or (b) fallback for expenses logged without a link (manual entry, Advisor, Telegram): the bill is its category's **only** budget item and the category has any unlinked expense in the period. With several items in a category an unlinked expense can't be attributed, so it doesn't mark a bill paid; the dialog instead says how much is logged there without a bill and asks the user to untick what it covered. Transfers are excluded as everywhere else. Rules live in `lib/bill-display.ts` (pure, tested); `getBills(month, year)` in `lib/queries/bills.ts`.

**Insight:** the Home/Analysis "not paid yet" card is now built from unpaid bills ("N bills not paid yet", budget amounts) instead of Pending categories, opens Pay bills, and always keeps its slot among the three insights when there are unpaid bills (it was last and could be pushed out). Shown only while the period is open. Category severity (ADR-048) is unchanged: the table's Pending chip is still per FIXED category.

**Not done:** the transaction edit form, Advisor and Telegram don't set `budgetItemId`; they rely on the fallback.

---

## ADR-053 — App design system: theme tokens, status tones, `components/ds`, enforced by tests

**Decision:** Every screen is built from a small in-repo design system documented in `DESIGN.md` (§7 maps it to code). Three layers: (1) semantic CSS tokens in `globals.css`, defined in all four theme blocks (`:root`, `.dark`, `.signal`, `.dark.signal`); (2) `src/lib/status.ts`, which maps each domain state to a `Tone` through `toneFor…` helpers and owns the only `TONE_CLASSES`; (3) presentational primitives in `src/components/ds` (`PageHeader`/`HeaderAction`, `SectionHeader`, `StatCard`, `Money`, `StatusChip`, `Meter`, `ListRow`, `ReadingGrid`, `ColorDot`). Each page has one primary `HeaderAction` in its `PageHeader`; section actions stay in their `SectionHeader`. Display rules (sorting, labels, chip choice) live in pure, tested `lib/*-display.ts` modules so components stay presentational. A dev-only `/settings/design-system` page renders every token and component.

**Why:** Before this, each screen mapped its own statuses to colour classes (vault tile, goals card, recurring list, due banner…), so "behind" or "over budget" looked different from page to page, and theme work meant editing every component. One mapping from state → tone → classes gives the same meaning everywhere and makes the Signal theme a token swap.

**Enforcement:** `src/lib/design-system-guard.test.ts` fails on raw palette classes, hex, `rgb()`/`hsl()`/`oklch()` in `src/components`, `src/app` and `src/lib`, with file:line (allowlist: icon, manifest, `themeColor`, user-chosen colours rendered via `ColorDot`). `src/app/theme-tokens.test.ts` fails when a token is missing from any of the four theme blocks. Chart series use `chart-1…8`, never status colours.

**Rollout:** Phase 1 (tokens, tones, ds, Home on the current month) then per-screen redesigns of Home, Vaults, Expenses, Installments, Savings & Loans and Trends (2026-10-05), then the page-header action rule across all screens (2026-10-06).

---

## ADR-054 — MoneyLover import retired; "now" is the current financial month

**Decision:** Transactions are logged only in the app (manual entry, Pay bills, vault funding, transfers, the Advisor, Telegram, Shortcut ingest). The XLSX parser, `actions/import.ts` and `import-form.tsx` are kept but marked `@deprecated`, because historical imported rows still live in the DB; `/settings/mappings` is relabelled "Legacy mappings" so that history stays categorised. Every screen derives the current month from `financialMonthYear(new Date(), startDay)` and never from the latest `ImportBatch`.

**Why:** Since ADR-030 the bot was the primary capture path and the weekly import only a backfill; in practice the import stopped being used. Screens that still read "the latest FINAL batch" froze on the last imported month. ADR-047 (forecast pacing) and ADR-049 (trends by calendar) were the per-feature consequences of this decision.

**Supersedes:** ADR-005 (MoneyLover XLSX as the sole import format) as the capture model. Do not build on the import path.

---

## ADR-055 — Form kit: `FormDialog` + `Field` controls; dates stay `YYYY-MM-DD` strings

**Decision:** All create/edit modals use `components/ds/form`: `FormDialog` + `FormFooter` (a bottom sheet on phones), every control inside a `Field`, amounts in `MoneyInput` (digits only, es-CO thousands), dates in `DateField`, dropdowns in `OptionSelect`, plus `SegmentedControl`, `TagInput`, `ColorPicker`, `CheckField`. Date values stay `"YYYY-MM-DD"` strings end to end in the form; `parseISODate()` (`src/lib/form-format.ts`) turns one into a local-noon `Date`, and `localISODate()` produces today's value in local time. Validation hints come from pure `lib/*-forms.ts` helpers. Migrated module by module (Vaults, Expenses, Installments, Loans, Settings).

**Why:** Hand-rolled forms per module had drifted and carried real bugs: `new Date("YYYY-MM-DD")` is UTC midnight, so due dates were saved a day early in Bogotá, and `toISOString()` made "today" become tomorrow after 7pm. One kit fixes those once.

**Mobile:** on touch screens `DateField` overlays an invisible native date input (iOS ignores `showPicker()`) and `OptionSelect` uses a native `<select>`; mouse/trackpad users get the styled dropdown. `FormDialog` locks background scroll and hangs the phone sheet from the bottom of the visual viewport (`offsetTop + height`, as `--vv-bottom`), so it sits above the keyboard. The focused field is revealed by scrolling only the sheet body (`revealDelta`); `scrollIntoView` also panned the page and pushed the sheet off screen. Earlier versions lifted the sheet by `innerHeight − visualViewport.height`, which iOS 26 home-screen apps report inconsistently (the sheet rose twice, or left the screen) (2026-11-19).

**Related:** stored loan/payment/entry dates are displayed as UTC calendar days via `formatStoredDate()` (`src/lib/format.ts`), which also keeps server and browser rendering identical (no hydration mismatch); "mark paid" stores local noon instead of now so evening payments keep their day.

---

## ADR-056 — Self-hosted fonts via `next/font/local`

**Decision:** Sora, DM Sans and JetBrains Mono are variable woff2 files in `src/app/fonts` (Fontsource, OFL licence included), loaded with `next/font/local` in `src/app/layout.tsx`, exposing the same CSS variables as before.

**Why:** `next/font/google` downloads the files at build time, and a failed download broke the Vercel build. Local files remove the network dependency; variable fonts keep it to one file per family.

---

## ADR-057 — Tags: soft, budget-free, many-to-many labels

**Decision:** A `Tag` model (unique normalized name, optional colour, optional `defaultAppCategoryId`) with implicit many-to-many joins to `Transaction` and `CounterpartyRule`. Names are trimmed + lowercased on every write path (`actions/tags.ts`, `setTransactionTags`, `tag-utils.ts` on the client). The ledger filters by tag and searches `#tags`; tags are edited inline on rows and at creation; `/settings/tags` manages them. In the bot, `propose_add_transaction` extracts `#hashtags`; a matched tag's default category outranks the model's own guess but never overrides a confident `CounterpartyRule` match. Rules can attach tags to every transaction they auto-record, on top of any hashtags in the message.

**Why:** Some groupings cut across categories (a trip, a person, a project) and must not affect budgets or severity. Making them categories would distort analysis; a lighter label with no budget semantics keeps the category model clean.

---

## ADR-058 — Share statements rendered in the browser

**Decision:** "What you owe me" summaries (a debtor's active loans, balance and last 3 payments; or selected installments) are built by the pure `src/lib/share-statement.ts`, rendered as a card component, and turned into a PNG in the browser with `modern-screenshot` (`src/lib/share-image.ts`), then shared through the Web Share API or copied to the clipboard; a plain-text version is offered too. The copy is Spanish because the recipients read Spanish (the app UI stays English).

**Why:** No server rendering or storage is needed for a one-off image sent from a phone. Constraints: clipboard image writes and file shares need HTTPS (or localhost) and a user click; capture uses layout size rather than `getBoundingClientRect` because the dialog's zoom-in transform would shrink it.

---

## ADR-059 — Ledger wallet quick filter remembered in a cookie

**Decision:** A wallet chip row above the Expenses tabs scopes both the ledger and analysis (`?walletId=`). The last pick is stored in the `ledger_wallet` cookie (`LEDGER_WALLET_COOKIE`, `src/lib/expenses-ledger-display.ts`) and read by the server page, so the next visit opens on that wallet; an explicit `walletId=all` beats the remembered value. The ledger always groups by day (the Day/Category/Wallet group-by was dropped); category chips ignore the category filter so the others stay visible.

**Why:** The user mostly looks at one wallet (daily spending), so re-picking it on every visit was friction. A cookie, unlike `localStorage`, is visible to the server component, so the first render is already scoped with no flash.

---

## ADR-060 — Loans and repayments move money through linked transactions

**Decision:** Money lent leaves a wallet, and money repaid arrives in one, through real Transactions (`lib/loan-ledger.ts`):
- `Loan.transactionId` (unique) is its outgoing transaction; `LoanPayment.transactionId` its incoming one (one repayment split across several loans shares one per wallet; it lands on each loan's wallet, as before). Linked rows don't count again in `computeWalletBalancesForAccount`, like `VaultEntry.transactionId`; unlinked legacy rows keep counting on their own.
- Lending and repaying are moves of your own money, not spending or income: their transactions are `isTransfer` and filed under the "Loans" category (itself `isTransfer`, so out of pickers and analysis). They show on the ledger but are changed from Savings & Loans only; the ledger opens a read-only note for them.
- `createLoan`, a single "Mark paid" on a debtor's installment and the Advisor create the loan with its transaction. "Pay all" accepts one group only (`payAllGroup`): your own installments, or one debtor's from one funding account (mixed selections are blocked, since each group may leave from a different wallet). A debtor's batch is one loan for the total, linked to the batch's transaction, filed under Loans whatever category; own installments keep the picked category.
- `InstallmentPayment.loanId` ties a debtor's slot to the loan it was paid under; `InstallmentPayment.transactionId` ties an own slot to the "Pay all" transaction that paid it. Unmarking a slot (or the Advisor's undo) shrinks that loan/transaction by the slot, or deletes it on its last slot; repayments already received stay. Deleting an own "Pay all" transaction from the ledger offers to unmark its slots (default yes).
- A *historical* loan has neither wallet nor transaction: its money left before it was recorded (e.g. inside a card payment), so it never subtracts; its repayments still count through their own transactions. `updateLoan` never gives one a wallet. `scripts/reconcile-javier-loans.sql` merges and links Javier's existing installment loans (run once per database after the migrations).
- `updateLoan` keeps the transaction's amount/date (and wallet, when the account changes) in step. `deleteLoan` has two intents: *a mistake* (default) deletes its transaction and unmarks the slots it paid; *forgiven* keeps both (the money did leave) and only drops the debt. Repayments received stay in the balance unless the user also deletes them. Deleting a repayment takes its share out of its transaction.

**Why:** Lending didn't show on any ledger, "Pay all" created one loan per installment against one summary transaction, and deleting such a loan left the money gone with nothing to explain it. Counting loans as spending would inflate the month you lend and turn the month you're repaid negative, so they're transfers.

---

## ADR-061 — Loose merchant/sender rule matching and history-based category fallback

**Decision:**
- MERCHANT and SENDER rules match on a loose key (`counterpartyMatchKey`, `lib/normalize-match-value.ts`): uppercase, no accents, only letters and digits. A rule matches when its key equals the candidate's, or is a prefix of it (rule key ≥ 4 characters); an exact key wins, then the longest prefix. "UBER RIDES", "UBER*RIDES" and "UBERRIDES" are the same merchant, and a "UBERRIDES" rule also catches "UBER RIDES*DL". Stored `matchValue`s are unchanged (still trimmed + uppercased, readable in Settings), so no data migration. ACCOUNT stays an exact digits-only match.
- When the model's category name names no real category, the transaction (single or batch row) takes the category the user most often gave past transactions whose note names the same counterparty (`lib/category-history.ts`, last 200 matching rows, transfers excluded, ties to the most recent). Only with no history does it fall back to the first category alphabetically. Priority: rule → tag default → model guess → history → alphabetical.

**Why:** Two Uber charges arrived as "UBER RIDES" while the rules said "UBER*RIDES"/"UBERRIDES"; exact matching missed them and the model's guess named no category, so both landed in Bills & Utilities, the first alphabetically, though every past Uber ride was in Going Out.

---

## ADR-062 — A rule's wallet label names the wallet it routes to

**Decision:** A CounterpartyRule routes by `walletId`; its `wallet` text is only a label. Readers now get the linked Wallet's name (`getCounterpartyRules` / `matchCounterpartyRule` return `walletRef.name`, falling back to the label when unlinked), so Settings → Rules "Routes to", the Advisor and the auto-record notice show the real wallet. Creating or updating a rule from a label alone (the Advisor's case) rewrites the label to the resolved Wallet's name, and migration `20261026120000_rule_wallet_labels` backfills existing rules.

**Why:** Rules showed "Bancolombia" (created before wallets existed), "Débito *4941" (the Advisor copied the bank message's account) or "—", though all of them routed to debit/daily.

---

## ADR-063 — Trends opens on Pace: this period so far against the same days last period

**Decision:** Trends has two views, Pace (default) and Months (the 3/6/12-month view, unchanged). Pace compares the current financial period up to today with the **same number of days** of the previous period, never a partial month against a whole one. It reuses the Advisor's `comparePeriodToDate()` (`lib/queries/period-comparison.ts`), which now also accepts an exact `walletId` next to the Advisor's wallet name; `getSpendingPace()` adds the day-by-day cumulative curves, the categories with an unpaid bill and the stored category styles. Display rules live in `lib/spending-pace-display.ts`: transfers and income never count as spend; categories split into "spending more" / "spending less" (largest difference first, < 1 peso counts as unchanged), with a New chip when last period had nothing and a Not paid yet chip when a drop is explained by an unpaid bill; the balance difference is split into started higher/lower, income, spending, transfers, and loans/vaults/adjustments, which add up exactly (`decomposeWalletChange`). The view is per wallet: it opens on the ledger's remembered wallet (`LEDGER_WALLET_COOKIE`, ADR-059) without changing it. More spend uses `toneForSpendDelta` (caution), less is positive.

**Why:** "Am I spending more than last month?" is the everyday question, and comparing day 10 against a full month always looks good. Scoping to one wallet keeps a one-off income or transfer elsewhere from distorting it, and sharing the Advisor's query keeps the page and the Advisor giving the same numbers.

---

## ADR-064 — "In vaults" counts only sourced money still in active vaults

**Decision:** `getLoansOverview().inVaults` is `sourcedMoneyInVaults()` (`lib/vault-utils.ts`) over non-archived vaults: per vault, the net of entries with a `sourceAccountId`, capped at the vault's actual balance and never below 0. Notional (unsourced) contributions never count, since that money is still in the accounts. Amends ADR-021's "sum of all sourced vault entry amounts, globally".

**Why:** Withdrawals and spends are stored without a source account, so summing sourced entries alone kept counting money already spent from a vault, and archived vaults kept adding to net worth.

---

## ADR-065 — An installment plan owes 0 once every slot is paid

**Decision:** Remaining capital is `computeRemaining()` (`lib/installment-utils.ts`): `0` when `installmentsPaid ≥ numInstallments`, otherwise `max(0, totalAmount − paid × monthlyAmount)`.

**Why:** `monthlyAmount` is rounded, so `total − paid × monthly` left a few pesos of residue and kept finished plans Active.

---

## ADR-066 — Wallets are managed in Settings, with delete rules shared by UI and server

**Decision:** `/settings/wallets` lists each account's wallets and lets the user edit name, colour, the Savings / Available flags, which wallet is the account's default, and the opening balance and date; add a wallet; and delete one. Rules (`lib/wallet-settings-display.ts`, `lib/actions/wallets.ts`):
- A wallet can't be deleted when it is the account's only wallet, its **main** wallet (`savingsWalletId`: entries and transfers land there), its **default** wallet (`defaultWalletId`: make another the default first), or while it still has transactions, loans, funded vault entries or rules. `walletDeleteBlocker()` drives both the dialog and `deleteWallet()`, which re-checks against fresh counts and returns `{ error }` (thrown messages are hidden in production).
- `includeInAvailable` is saved only for a Savings wallet. The default can only be moved to another wallet, never unset. Opening balance/date are sent only when changed, so re-saving doesn't shift the opening time of day.
- Names are unique per account (`@@unique([accountId, name])`). Writes revalidate Settings, Home, Savings & Loans and Expenses.
- Role chips use `toneForWalletRole`: balance roles (Savings, Available) are info, routing roles (Default, Main) neutral.

**Why:** Wallets had no screen of their own to rename, re-flag, add or remove them. Sharing one pure rule between the dialog and the action means the dialog never offers a delete the server refuses.

---

## ADR-067 — Safe to spend: spending wallets minus what is committed before payday

**Decision:** Home gets a "Safe to spend until payday" card under the hero row (Available balance stays as it is). `getSafeToSpend()` (`lib/queries/safe-to-spend.ts`) feeds the pure rules in `lib/safe-to-spend-display.ts`:
- **Base** = Σ balances of wallets flagged `Wallet.isSpending` (new column, default `false`, editable in Settings › Wallets as a "Spending" role). Not derived from `isSavings`: a non-savings wallet such as Investments pays its own fixed costs and is not day-to-day money.
- **Committed** before the financial period ends (`startDay`): unpaid bills (`getBills`), unpaid installment slots due this period (`getMonthSummary`), vault set-asides still needed (`getVaultObligations`), and active recurring expenses with no funding vault whose `nextDueDate` falls before the period end (overdue included). Recurring expenses linked to a vault are already inside that vault's set-aside.
- **Paid from**: each bill / installment / vault is assigned the wallet of the majority of its last 3 payments (bill-linked transactions, installment slots' transaction or loan wallet, sourced vault contributions; ties go to the most recent). A commitment paid from a wallet that is not a spending wallet is **not** subtracted and is reported as "Paid from X · not counted". No history means it counts.
- **Per day** = safe ÷ days left in the period (today included). **Usual pace** = expenses from spending wallets over the 3 previous periods ÷ their days, leaving out transfers, bill payments, vault funding, loans and installment payments. `runsOutOn` = today + ⌊safe ÷ usual⌋ days when that lands before payday.
- **Tone** (`toneForSafeToSpend`): danger below zero, caution when the per-day amount is under the usual pace, else positive.
- Money owed to you (loans) never counts (ADR-020). The Advisor reads the same numbers through `get_safe_to_spend`.

**Why:** Available balance mixes savings, investments and money already promised to bills. The everyday question is "how much can I still spend before payday", and answering it from the same queries Home and the Advisor already use keeps every surface on one number. Inferring "paid from" from history avoids a wallet field on every bill, installment and vault, and a one-off exception does not flip it.

## ADR-068 — Safe to spend counts expected income, card payments and fixed budgets left; leisure vaults are optional

**Decision:** `getSafeToSpend()` (ADR-067) adds four inputs, all inferred from history so nothing new has to be entered. The rules are pure, in `lib/safe-to-spend-display.ts`:
- **Expected income.** A non-transfer income into a spending wallet. Occurrences are keyed by normalised note and clustered by day-in-period (±3 days). A slot that shows up in each of the last 3 periods is expected this period at its median amount and median day, if it hasn't landed yet. Once today is more than 3 days past that day it is **late**: it stops counting and the card shows an "Income late" state. The red line ("until it lands you have X") shows while income is expected and the spending wallets are below zero.
- **Card payments.** Expenses in the "Credit Cards" category (`CARD_PAYMENT_CATEGORY`) from a spending wallet with no installment slot linked, keyed by note (the part before " - "). A key paid in 2 of the last 3 periods and not yet this period is subtracted at its median amount.
- **Fixed still to spend.** For each category with FIXED, non-bill budget items: budget − what has been spent in it this period, never below 0.
- The **usual pace** counts only variable spending: card payments and every category with a fixed or bill budget item are left out, since they're committed separately (and bills paid before ADR-052 aren't linked to their item).
- **Debtor installments.** Installments with a `debtorId` or `fundingAccountId` are never subtracted and are listed as "For debtors · not counted", whatever wallet paid them.
- **Leisure vaults** (`VaultKind.LEISURE`) are **optional**. They are not committed and are shown below the total as "Fund X", with what would be left. Mandatory vaults stay committed.
- **Make installment suggestion.** A card-payment key with the same amount (±2%) in 2 periods, or with "cuota" in its note, is suggested as an installment. The dialog pre-fills description, monthly amount and card, and asks only for the payments left (plus an optional debtor). Accepting creates the installment and links the past payments as paid slots, so they move from "Card payments" to "Installments still due". "Not an installment" records an `InstallmentSuggestionDismissal`, keyed by the note key.

**Why:** On real data the ADR-067 number said "safe" while the mid-month payroll, the card bills paid around the 10th and fixed budgets such as Pets weren't in it. Inferring them from history keeps the card honest without new forms. Leisure vaults are choices, not obligations, so treating them as committed made the number too pessimistic. Turning repeating card payments into installments gives the full monthly installment total. This is a stopgap until a proper income schedule exists.

---

## ADR-069 — Declared income schedules with a split rule; moves only on approval

**Decision:** Income can be declared as an `IncomeSchedule`: name, kind (SALARY, PRIMA, BONUS, OTHER), expected amount, first expected date, the wallet it lands in, and `cadenceMonths` (null = once). Occurrences are **derived**, not stored: `firstDate + k × cadence`, until `endedOn`. An `IncomeReceipt` is stored only when something happens to one occurrence (keyed by schedule + due date): it was RECEIVED (actual amount, date, optional matched transaction/account entry) or SKIPPED. Pure rules live in `lib/income-display.ts`.
- **Split rule.** `IncomeAllocationRule` rows on the schedule: a vault **or** a wallet and a percentage, total ≤ 100%. The rest stays free in the landing wallet. Percentages apply to the amount that actually landed, so a bigger or smaller prima scales every line.
- **Landing.** An occurrence shows as *landed?* when a positive non-transfer transaction into its wallet, or a positive `AccountEntry` on its wallet's account, falls between 5 days before (20 for primas, bonuses and other income, ADR-073) and 10 days after its date with at least half the expected amount. A match is only a suggestion. Until it is confirmed the occurrence is *expected*, then *late* 3 days after its date.
- **Approve split.** Nothing moves by itself. Approving records the receipt and, per ticked line, a vault entry funded from the landing wallet with a linked outgoing transaction there (`VaultEntry.transactionId`, like ADR-045, but in the transfer category with `isTransfer` so it never counts as spending), or a paired wallet transfer (ADR-046). Either way the move shows in the landing wallet's ledger. Each move is linked through `IncomeAllocation` so the history shows what came from which income. The user can untick lines or change amounts, and can opt to expect the new amount from then on (updates the schedule's amount).
- **Skip / stop.** "Not this time" records a SKIPPED receipt; later occurrences stay planned. "I don't get it anymore" sets `endedOn`; past receipts and their moves are kept.
- **Safe to spend (ADR-067/068).** Declared schedules landing in a spending wallet replace inference: when at least one exists, expected income comes only from declared occurrences due in this period that have no receipt and no landed match; otherwise `inferExpectedIncome` stays as the fallback. Income into a non-spending wallet (the prima into savings) is never counted.

**Why:** Primas and bonuses aren't monthly, so inference can't see them, and the split Daniel does by hand every June and December was invisible to the app. Deriving occurrences keeps one place to change the amount or stop a schedule. Moving money only on approval keeps the user in control and keeps every move a normal, undoable vault entry or transfer. Supersedes the "stopgap" note in ADR-068 for anyone who declares their income; the June handoff's ADR-018 number is stale.

---

## ADR-070 — A sinking fund's balance covers its expenses in order; split moves count as spending

> Coverage and the monthly ask are superseded by ADR-072 (per-expense envelopes). Skip cycle, the pay warning, the funding category and split moves as spending still stand.

**Decision:** Pure rules in `lib/vault-allocation.ts`.
- **Coverage.** A vault's balance fills its active recurring expenses one at a time, each up to its estimated amount, in coverage order: `RecurringExpense.vaultPriority` first (lower first, set by "Cover first" / move down in the expense dialog, `moveRecurringPriority`), then soonest due. Nothing is stored per expense: it is a reading of the balance, so reordering, skipping or paying changes it at once. Moving an expense to another vault clears its priority.
- **Monthly ask.** Per expense, `(estimated − covered) / monthsUntilDue`, with `covered` taken from the balance at the start of the financial month (before this month's deposits) so depositing the ask doesn't move it. A RECURRING vault's `requiredThisMonth` is the sum of those asks minus this month's deposits (`vaultCoverage`), and it is Underfunded while that is above 0. Replaces "sum of set-asides − balance", which let a vault holding one month's share ask for nothing the next month. A recurring expense is Funded when its own share covers it, no longer when the whole vault balance does.
- **Skip cycle.** `skipRecurringCycle` rolls the due date one cycle without paying (logged as a 0 `RecurringExpensePayment`, note "Skipped"), freeing its share for the others.
- **Pay warning.** Paying more than the expense's share names the sibling expenses that end short (`shortfallsAfterPaying`). It warns, it doesn't block; the vault balance stays the only hard limit.
- **Split moves are spending (amends ADR-069).** Money moved into a vault on an approved income split is a categorized expense, like a wallet contribution (ADR-045), not a transfer: spend is recognised when money is set aside, and paying from the vault records no transaction. `fundingChunks` splits it by the category of the expenses it ends up covering (one `VaultEntry` + `Transaction` + `IncomeAllocation` per category), and the rest under the new `Vault.fundingCategoryId`. Approval fails with a message when some of it has no category. The migration backfills `fundingCategoryId` from each vault's most-used funding category, else its soonest expense's category; the Fund dialog preselects it.

**Why:** A vault funding two expenses showed both as Funded off the same pesos, and nothing said how much of the balance was whose, so taking money for one silently underfunded the other. Split moves were transfers, and withdrawals never record a transaction, so prima money set aside for SOAT or Botox never showed up as spending in any category. Consequence: a large split shows up as spending in the month it is moved, not spread over the months it pays for.

---

## ADR-071 — Installment interest accrues by the days of the card's billing period

**Decision:** Amends ADR-007. Slot k's interest is `balance_k × (rate / 100 / 30) × days_k`: simple daily interest, where `days_k` is the number of days between the two statement closings slot k is billed for (`billingPeriodDays` in `lib/installment-utils.ts`). The closing day is the installment card's `billingClosingDay`, clamped to the month's length (31 → 30 or 28). Without a card or closing day, `days_k` = 30, which is the old `balance × rate`. Capital (P/n) and the balance (`P × (n − k + 1) / n`) are unchanged.
- **Every reader passes the card calendar:** month summary, overdue slots, card summaries, pay/unmark actions, the agent's create and mark-paid proposals, and the form's first → last preview (once a card and first payment date are set).
- **Rate precision.** Issuers show the m.v. rate rounded: Falabella's "2,09%" is 2,089% (28,16% E.A.). Storing the rate with three decimals makes the slot match the statement to the peso. With 2,09%, the difference is under 10 pesos.
- **Not modelled yet (Nu):** the first slot has no interest when the purchase falls inside its billing period, and the second slot carries interest from the purchase date. Both need a purchase date, which isn't stored.

**Why:** Slots never matched the statement to the peso. Checked against Falabella's Cuota Javier (Dec: 160.956,31; Jan: 157.384,12): the implied daily rate is identical across a 31-day and a 30-day period, so issuers charge interest by day, not as a flat monthly rate. Consequence: the amount of a slot already paid changes slightly once this rule applies. Unmarking an older paid slot takes back the new amount, not the amount it was paid with, so a linked loan or transaction can be off by a few hundred pesos.

---

## ADR-072 — Each recurring expense has its own envelope in its vault

**Decision:** Supersedes ADR-070's coverage and monthly ask. Every vault entry writes `VaultEarmark` rows: the part of it that goes into (+) or out of (−) one recurring expense's envelope. An expense's envelope in its funding vault is the sum of its earmarks there. Pure rules in `lib/vault-allocation.ts`, loading and writing in `lib/queries/vault-envelopes.ts`.
- **Monthly ask.** Per expense, `(estimated − covered at the start of the month) / monthsUntilDue`. "Start of the month" is today's coverage minus this month's deposits into the envelope, so depositing the ask doesn't move it. A RECURRING vault's `requiredThisMonth` is the sum of what each ask still lacks.
- **Deposits** (wallet contribution, notional contribution, income split, Advisor): first each expense's pending ask, side by side, pro rata when the deposit is short. Then the rest in priority order, each up to its amount. Anything beyond that stays unassigned.
- **Withdrawals.** Paying an expense from its vault takes from its own envelope, then unassigned money, then the other envelopes from the last in priority order; the pay dialog names whoever ends short (`shortfallsAfterPaying`). A plain withdrawal starts at unassigned money.
- **Unassigned money** (balances from before envelopes, deposits above every need, an envelope above a lowered estimate, money of an expense deleted, paused or moved to another vault) covers expenses in priority order when reading the vault, until it is spent. No backfill: existing balances read exactly as under ADR-070.
- **Priority** (`vaultPriority`, then soonest due) decides who gets extra money first and who gives it up last. Reordering moves no money.
- **Skip cycle** keeps the envelope; its next asks shrink by what it already holds.
- Deleting a vault entry deletes its earmarks (cascade). An envelope above what the balance can back is trimmed from the last in priority order when reading.

**Why:** ADR-070 read one balance as a waterfall: the soonest expense took every peso, so a vault asking 87.5k for Tecno and 77.5k for SOAT showed all of it on Tecno. Envelopes make the asks, the coverage and where a deposit lands the same numbers, and each expense accrues its share over its own cycle, which keeps a buffer for price increases or a skipped month. The waterfall alternative (one level ask, filling in order) asked less at first but ran the vault to zero at every due date.

---

## ADR-073 — Approving income keeps the ledger in step; primas match up to 20 days early

**Decision:** Extends ADR-069.
- **Match window by kind.** A landing matches from 5 days before a salary's date, and from 20 days before a prima's, bonus's or other income's date (`MATCH_DAYS_BEFORE`), to 10 days after either.
- **Mark received ahead.** An *expected* occurrence due within 31 days (`canMarkReceived`) can be marked received from the next-income card and from its detail (opened from "Coming in", ADR-074), not only once it is late.
- **The income transaction.** Approving decides it with `ledgerEffect`. When nothing was matched it creates a positive transaction in the landing wallet, category "Income", with the landed amount and date, and links it to the receipt. When the matched transaction's amount differs from the landed amount, it updates that transaction's amount. A matched account entry is never rewritten. The dialog says which of these will happen before Approve.

**Why:** The December prima expected on the 18th landed on the 10th and wasn't detected, and there was no way to mark an expected income as received early. "Mark received" without a match recorded the receipt but left the wallet balance short, so an income logged only through /income never reached the ledger.

## ADR-074 — Income history, undoing a split, and vault moves deleted with their transaction

**Decision:** Extends ADR-069/073.
- **Rows open the occurrence.** A "Coming in" row opens that occurrence, not the schedule: an expected one shows its planned split with Mark received (within 31 days), Skip this one and Edit income; a landed or late one opens the approve dialog as before. Rows carry a chevron.
- **History.** Received and skipped occurrences leave "Coming in" (`comingInRows`) and are listed under History: receipts due in the last 6 months or later, newest first, each with what its split moved, one line per vault or wallet (`groupMoves`).
- **Undo.** `reopenIncome(receiptId)` deletes the split's vault entries and their transactions, its transfer pairs and the receipt, all in one transaction. The occurrence is pending again: Landed while its income transaction still matches. The income transaction stays, and an "expect this amount next time" change is not reverted. The same action undoes a skip or a receipt with no split (`reopenLabel`).
- **Deleting a vault move's transaction deletes its vault entry.** `deleteTransaction` on a transaction linked to a `VaultEntry` deletes the entry (and its earmarks) too, like deleting the entry from Vaults deletes its transaction. Either way the income split's `IncomeAllocation` for that move goes too, and deleting a transfer leg drops the split's record of that transfer. The Expenses delete confirm says which vault loses the money and, for a split, links to Income to undo it whole.

**Why:** Clicking a row opened the schedule editor, there was no record of what a split had moved, and undoing a split meant deleting its transactions from Expenses. That left each vault entry behind without its transaction: the vault kept the money, and the wallet still counted it as set aside, so neither balance came back.

---

## ADR-075 — Installment interest shown; whose filter; purchase date

**Decision:** Builds on ADR-071 (daily interest) and ADR-068 (debtor installments).
- **Interest of a slot** = what the slot costs − its fixed capital, `round(P/n)` (`slotInterest`). **Interest still to pay** = the interest of every slot not paid yet, earlier unpaid slots included (`interestLeft`). Both in `lib/installment-utils.ts`.
- **Whose.** An installment is *for a debtor* when it has a debtor or a funding account (`isForDebtor`, the rule Safe to spend already uses). Their interest is paid back by them, so it isn't your cost.
- **Installments page.** The hero gains "Interest still to pay" (your own installments). Its ⓘ, beside the label (`Reading.info` in `ReadingGrid`) so the tile stays two lines, gives this month's unpaid share and the debtors' interest apart. Each row shows "+ $X interest" under Remaining; each slot to pay shows its interest in the subtitle (not beside the amount, so chips stay aligned).
- **Whose filter** (All · Mine · For debtors, active counts) sits in the page header (its own row under it on phones) and filters both tables (To pay, earlier unpaid and All installments). A selected card still filters the whole page first. The hero is not filtered: it always counts your own interest and names the debtors' apart. Rules in `lib/installment-display.ts` (`filterByWhose`, `whoseCounts`, `interestSummary`).
- **Home.** Safe to spend's installments ⓘ adds "$X of it is interest" (your own unpaid slots this period) and a link to Installments. Nothing else changes there.
- **Purchase date.** `Installment.purchaseDate` (nullable), an optional field in the form, shown in the row ("bought Mar 22"). Display only: it doesn't change interest yet. It is what ADR-071's Nu first-slot rule needs if it gets modelled.
- **Advisor.** `get_installments` returns `purchaseDate`, `forDebtor` and `interestLeft` per installment and `interest` totals.
- **Subscriptions** (recurring charges detected in the ledger): designed on the mockup canvas, on hold. Not built.

**Why:** Interest was visible only as "+int" beside the monthly capital, so what installments really cost wasn't on screen. Debtor installments are mixed into the same list, and the purchase date wasn't recorded anywhere.

## ADR-076 — Icons: Phosphor, regular weight, Fill for the current state

**Decision:** The app's icon set is Phosphor (`@phosphor-icons/react`, MIT), replacing Lucide. Builds on the icon registry (`lib/icons.ts`, the only module that imports the library).
- **Weight.** Regular everywhere (1px at 16px, the weight of a 1.5px stroke on a 24 grid). **Fill** only for the current or selected state: the active sidebar item (Settings while on a settings page) and the current bottom-nav tab. **Bold** only for a glyph on a coloured fill that must read at small size (the check on a selected colour swatch). No Light, Thin or Duotone.
- **Sizes.** 16px inline (buttons, rows, chips at 14px), about 60% of the tile in a coloured tile (22px in 36px; smaller blurs, as the 1/16 stroke falls on fractions of a pixel), 22–24px in the phone bottom nav and the "+" button. Colour is always `currentColor`, so tones keep coming from `lib/status.ts`.
- **Registry stays the contract.** Semantic names (`AddIcon`, `VaultIcon` …) and `IconComponent` don't change; only their targets do. The registry imports Phosphor's SSR-safe entry, so server components keep rendering icons without an `IconContext` provider. Category keys (`lib/category-keys.ts`) are unchanged: only their mapping in `lib/category-style.ts` points at Phosphor glyphs, so no data migration.
- **shadcn.** `components.json` `iconLibrary` becomes `phosphor`; the `components/ui` primitives import from the registry like the rest (ESLint already enforces it).
- **Own glyphs.** Concepts no set draws well get a glyph drawn on Phosphor's 256 grid with its regular stroke (16 units, round caps and joins), checked with the icon-design skill's audit (1px at 16px, same as Phosphor). Path data lives in `lib/icon-paths.ts`; the registry wraps it with Phosphor's props. Today: Installments (a card paid in three parts) and Advisor (a speech bubble with rising bars, replacing the robot cliché), both with a Fill version for the nav; Income split (a coin branching into three). Subscriptions use Phosphor's Crown simple: a drawn renewal loop around a coin read as "refresh", and a calendar with a renewal arrow lost to the crown, the "plan" mark people know from apps. Vaults use Phosphor's Vault (a safe: the section's name, reads at 16px) — a drawn jar didn't read. Safe to spend uses Phosphor's Gauge.
- **Category icons.** Each category gets an icon of its own: no two unrelated categories share one, and none falls back to the generic Tag. The name rules in `lib/category-style.ts` are ordered so a name matches its most specific rule (credit card before car, phone bill before bill, gastos before gas); a rule added for names that used to fall back keeps the colour they already had. Stored overrides that pointed at the wrong glyph were cleared (Car, Personal Care, Family, Love) and Services, the subscriptions, stores `subscription`.
- **Merchant logos.** A ledger row whose note names a known merchant (Netflix, Spotify, Claude, Apple, Apple TV, Medium, Paramount+, YouTube, Amazon incl. Prime, Google incl. Workspace) shows that merchant's logo instead of the category icon, so subscriptions in one category tell apart. Logos come from Simple Icons (CC0; the marks stay their owners' trademarks), are drawn in the row's category colour, never in brand colours, and matched by `lib/merchant-logos.ts`. Amazon and Google come from Simple Icons v10 (later versions dropped them). A merchant with no open logo (Rappi, Mercado Libre, Disney+) keeps the category icon, the crown for Services; no initials, so the ledger shows only real marks.

**Why:** Lucide at its default 2px stroke is the stock shadcn look, the one that reads as generated. Four candidates were compared inside Finance Lab components on the mockup canvas (row "Iconography · candidates": Lucide today, Lucide 1.5, Phosphor regular, Hugeicons stroke rounded) in all four themes, desktop and phone. Phosphor has the most distinct forms at 16px, a Fill weight that marks the current state without tinting a background, good finance coverage (vault, piggy bank, hand coins, receipt, bank) and first-class shadcn support. Lucide 1.5 is lighter but the same look; Hugeicons is the most distinct but some glyphs get busy at 16px and its free tier is one style only.

## ADR-077 — Native theme family, chosen in Settings › Appearance

**Decision:** A third theme family, **Native** (Apple-style), next to Default and Signal, and the family becomes a per-device choice in Settings › Appearance instead of a deployment setting.
- **Colours.** Apple system colours, with the ones that miss WCAG AA replaced: light primary `#0066D6` instead of `#007AFF` (white on it 5.4:1 vs 4.0:1), light success `#1E7B34` instead of `#248A3D` (4.4:1). Dark keeps `#0A84FF`, but white on it is 3.65:1, so primary-foreground is black (5.8:1), as Default dark already does with its green. Warning, destructive, info and unplanned use Apple's high-contrast variants in light. No `surface-glow`. `--radius` 0.5rem (cards ≈ 14px).
- **Type.** Fonts became per-theme tokens (`--font-body`, `--font-display`, `--font-num`). Native leads with `-apple-system, BlinkMacSystemFont` (SF, which can't be served as a web font) and falls back to the app's own DM Sans / Sora / JetBrains Mono, so Windows and Android look as today. Inter was rejected: it reads as a template default.
- **Material.** New tokens `--material` / `--material-filter` and a `.material` utility for floating chrome; today only the phone bottom nav. Default and Signal keep their previous look (card at 60% + 24px blur); Native adds `saturate(180%)`.
- **Choosing.** Mode and family are cookies (`theme`, `theme-family`) read by the root layout on the server, so the first paint is right and nothing flashes; switching changes `<html>`'s classes in place and rewrites both cookies (`setTheme`). `THEME_FAMILY` stays as the default before a cookie exists. `useTheme` reads `<html>`'s classes through `useSyncExternalStore`, so the sidebar toggle and the Appearance page never disagree.
- **Not in this step.** Apple component shapes (switches, inset grouped lists, capsule buttons, sheets): decided later, with the theme running.

**Why:** An Apple-like look was assessed and mocked on the canvas (row "Theme · Native"); layers 1–3 (tokens, type, material) are cheap because components only use tokens. A per-device choice lets each theme be tried on the real data without a redeploy. Settings › Appearance was mocked first (board "Settings › Appearance").

## ADR-078 — Native component shapes and Liquid Glass, without family-aware components

**Decision:** Layer 4 of the Native family (ADR-077) changes how components draw themselves, never the layouts, and components stay unaware of the family.
- **Tokens first.** A shape that is a value becomes a token defined in all six theme blocks, with Default/Signal set to today's values (no pixel moves there): `--button-radius(-sm)`, `--button-outline-bg/-border/-fg/-hover-fg`, `--button-quiet-fg`, `--control-fill/-border` (new `.control-surface` utility for every text-entry surface), `--segment-border/-thumb/-thumb-shadow`. Native: capsule buttons, outline as grey fill with blue text, blue ghost buttons, filled borderless inputs, borderless segmented control with the iOS thumb lift.
- **Slots second.** What a value can't express is drawn in `src/app/themes/native.css` (unlayered, so it beats the component's utilities) from `data-slot` hooks: CheckField's checkbox as a switch (left of the label, as today; still a checkbox), ListRow's icon tile solid with a white glyph (`data-tone` picks the colour), the PageHeader title as a 34px large title under 640px, and the FormDialog phone sheet with 26px corners and the iOS grabber. New hooks: `data-variant` on Button, `data-slot="icon-tile"` + `data-tone` in ListRow, `data-slot="page-title"`, `data-slot="sheet-grabber"`.
- **Liquid Glass, floating chrome only.** `.material` gains sheen, edge, highlight and shadow tokens; new `.material-accent` (the "+" button) and `.material-bar` (the Expenses phone sticky bar). Native: 6px blur + `saturate(200%)`, a top-down sheen, a specular rim (inset highlights) and a soft lift; the "+" is tinted glass. Never on cards or data. No refraction (`backdrop-filter: url()` is Chromium-only) and no scroll morphing.
- **Guard.** `native:` / `signal:` variants in a className fail `src/app/theme-slots.test.ts`; the unused `native` custom variant was removed.
- **Not changed.** Grouped lists, chevrons and form rows were mocked and rejected: they are layout changes, and they would apply to one family only. Vault card tiles and other icon tiles outside ListRow keep the soft tint for now.

**Why:** A theme family should be a skin over the same app. Mocked first on the canvas (row "Theme · Native — layer 4": components board, phone board, material vs Liquid Glass board). Tokens keep the change visible in one place per value; slots keep the rare redraws in the family's own file.

## ADR-079 — One header order; wallet scope as a menu; Today in the month slot

**Decision:** Every `PageHeader` orders its controls view · scope · toggles · primary action (DESIGN.md §7 "Page actions").
- **Wallet scope.** The wallet chip row on Expenses and Trends Pace (ADR-059, ADR-063) becomes `WalletMenu` in the header: an outline button with the wallet's dot and name, opening every wallet in account order with a check on the current one. The phone sticky bar uses the same menu, compact. The remembered wallet (`LEDGER_WALLET_COOKIE`) and `walletId=all` are unchanged; the "Opens on" line moves into the menu as a footnote. The chips' activity ordering went with them (`walletChips`, `getWalletActivity` removed).
- **Expenses view.** Analysis/Ledger moves from under the chips into the header as its first control; on phones it is the controls' first line, month + wallet the second.
- **Today.** Month navigation (Expenses' `PeriodSelector`, Installments' `MonthNav`) has one slot beside the label, `MonthStatusSlot`: "In progress" on the running month, a "Today" capsule on any other month, in the same place so nothing shifts. Installments shows nothing on its running month. On phones the month name is short and "In progress" is hidden.
- **Installments order.** Whose · month · privacy · Add installment.

**Why:** Chips took a row of their own, hid wallets under "N more" and put "Opens on" on its own; the header already held scope (the month), so the wallet belongs beside it. The old Today button appeared after the next chevron and pushed the row. Mocked first on the canvas (row "Page header · wallet filter + one control order").

## ADR-080 — Undo a recurring expense's latest Pay or Skip

**Decision:** The recurring expense detail shows its latest payment ("Last paid" / "Skipped", the due date it was for) with Undo, confirmed in the footer like Skip cycle. `undoRecurringPayment(id, paymentId)` deletes that `RecurringExpensePayment`, deletes its vault withdrawal if any (`deleteMany`: it may already be gone from the vault ledger; its `VaultEarmark`s cascade, so the money is back in the expense's envelope, ADR-072) and sets `nextDueDate` back to the payment's `dueDate`, in one transaction.
- Only the latest payment, one at a time; the action refuses if `paymentId` is no longer the latest (stale dialog).
- A Skip (0 payment) or a payment not made from the vault only moves the date.
- Due dates in the dialog are read as UTC days (they are stored at UTC midnight; Bogotá read them as the day before).

**Why:** A wrong Pay or Skip left the due date a cycle ahead and the withdrawal to be found by hand; payments were written but never shown. Mocked first on the canvas (row "Vaults · Recurring · undo the last payment").

## ADR-081 — Financial periods are UTC days; "today" is the Bogotá date

**Decision:** Period bounds and period assignment never depend on the server's time zone.
- A stored date belongs to its **UTC calendar day**. `getFinancialPeriodBounds` returns UTC midnights (`Date.UTC`), `financialMonthYear` reads `getUTC*`; day math uses `utcDayNumber` / `addUTCDays` (`lib/financial-period-utils.ts`). Ledger day groups, Pace curves, Safe to spend day indexes and labels follow.
- **"Today"** is the calendar date in `APP_TIME_ZONE` (America/Bogota, no DST) as UTC midnight: `appToday(now)`. The current period is `currentFinancialMonth(startDay, now)`, never `financialMonthYear(new Date(), …)`; `currentPeriodDay`, `trendWindow`, `periodProgress`, Safe to spend and the income plan (`todayValue`) use it, so the period doesn't roll over at 7pm on the 24th.
- **Writes store a day, not an instant.** A date field the server fills stores UTC noon of the day (`storedDay`): defaults use `appTodayStored()` (recurring Pay's vault withdrawal, vault entries, account and wallet opening dates), Advisor/Telegram values go through `toStoredDay` ("YYYY-MM-DD" → that day, a timestamp → its Bogotá day, missing → today) and proposals default to `appTodayISO()`, never `toISOString().slice(0, 10)` (the UTC date, tomorrow after 7pm). Audit timestamps (`paidAt` of a recurring payment, `resolvedAt`, `archivedAt`) stay instants. The Advisor prompt, the chat snapshot, installment due labels and share statements read today in `APP_TIME_ZONE`; Advisor card summaries and the snapshot's "current month" are the financial month.
- Rows written as instants before this (00:00–05:00Z, not exactly midnight) show a day late; `scripts/fix-evening-timestamps.sql` moves them to noon of their Bogotá day (dry run by default; 11 rows in the prod copy, none on a period boundary).

**Why:** Prod (Vercel, UTC) and local dev (Bogotá) built bounds with local `new Date(y, m, d)` and read `getDate()` locally, so four Daily rows dated 2026-11-25 (00:00Z, 464.989) fell in December in prod and November locally: November spend and December's Daily opening balance differed (+27.860 vs −437.129). UTC days, not Bogotá days, because every date-only write lands on the intended UTC day — Advisor/Telegram `new Date("YYYY-MM-DD")` at 00:00Z (19:00 the day before in Bogotá), manual entry `T12:00` from the browser at 17:00Z, income at 12:00Z — and the UI already formats dates with `timeZone: "UTC"`. Prod's numbers don't change; local dev now matches them. Tests in `financial-period-utils.test.ts` pin this under TZ=UTC, America/Bogota and Asia/Tokyo.

## ADR-082 — Spending blocks: Fixed, Essentials, Flexible

**Decision:** Every spending category belongs to one block, stored on `AppCategory.block` (`SpendingBlock`: `FIXED` / `ESSENTIAL` / `FLEXIBLE`; null = not sorted yet, or not spending at all — Income, Investment).
- **Fixed** is paid once a month, same amount (the bills). **Essentials** are needed every month but the amount moves (Supermarket, Pets, Services, Gas, Pharmacy, Car). **Flexible** is optional spending, card and debit (Credit Cards, Going Out, Variable…).
- The block belongs to the category, not to its budget items. `BudgetItem.budgetType` (Fixed / Variable) and `isBill` stay as they are and keep driving Pay bills; Settings › Categories shows the type only inside an expanded row.
- Migration backfill: a category with a bill → Fixed; any other category with a budget item → Flexible; the rest stays null. Essentials are chosen by hand (Settings › Categories, edit dialog). New categories start in Flexible.
- **Analysis** has two views. **Categories** (default) keeps the old layout: savings hero, Needs attention, then one card per block in place of the Fixed / Variable cards — Fixed shows bills paid and overspend, Essentials which categories went over, Flexible card payments vs debit — and the category table grouped by block. A card is a filter (`?block=`; click again or the chip to clear). **Blocks** (`?analysis=blocks`) is the plan (`lib/block-plan.ts`):
  - *This period's plan*: income minus spending; planned to save = income − budget; still budgeted = what each block has left (overspend in one category eats what another in its block left; 0 once the period closes); on track = income minus spending − still budgeted, and how far that is from the plan. One bar splits the income into the blocks, spend outside them and what's not spent yet.
  - *Essentials · this period vs the last 3*: spend, budget tick, average marker (`getCategoryAverages`, the three financial periods before the one shown, same wallet filter). The cards live in one view only, so nothing is shown twice. Categories as tiles, 3 per row on desktop (2 medium, 1 phone), so a longer Essentials list grows in rows, not in one tall column.
  - *Flexible · next period*: your own installment slots due in the next period (same calendar-month rule as Installments and Safe to spend; a debtor's are left out) against the Flexible budget, the ones ending within 3 periods, and, for the running period, which period a card purchase made today lands in (next statement closing → first due day after it). Committed and installments on the left, the card cut-offs on the right (desktop).
  - Order: plan → *From the plan to Safe to spend* (ADR-083) → Essentials → periodic purchases (ADR-084) → Flexible next period. Every section full width, columns inside, so no two cards sit side by side at different heights.
- Rules live in `lib/spending-blocks.ts` (tested).

**Why:** Month after month money not spent in one category moved to another, so nothing was saved. The data (Daily wallet, Sep–Dec 2026) showed Fixed exact, Flexible within budget, and Essentials running ~300–450k over on periodic bulk buys. Fixed / Variable came from budget items and mixed "is a bill" with "can I cut it"; judging Essentials on one period hid the pattern. Next: Safe to spend holds Essentials left + planned savings instead of "Fixed still to spend" (phase 2), and a vault for periodic purchases (phase 3).

## ADR-083 — Safe to spend holds Essentials and the planned saving

**Decision:** Safe to spend (ADR-067/068) keeps what the spending blocks (ADR-082) and the plan still need.
- **Essentials still budgeted** replaces "Fixed still to spend": the Essentials block's budget minus its spend this period, in any wallet, never below 0 — overspend in one Essential eats what another has left (`essentialsStillBudgeted`). Fixed-block categories are bills, already held as "Bills not paid yet".
- **Savings this period**: income (received into spending wallets this period + still expected) − every budget item, less what already moved this period from a spending wallet to a savings wallet (a transfer pair landing in an `isSavings`, non-spending wallet); never below 0 (`savingsPlan`).
- The usual pace leaves out bill, Fixed and Essential categories (their money is held), so only Flexible spending is "usual".
- **Card payments are inferred per card**, not per note. Every Credit Cards payment from a spending wallet counts, linked to installment slots or not: a linked one belongs to its slots' card, an unlinked one to the card its note names as a whole word; payments naming no card are left out. A card paid this period is done. Otherwise its usual bill (median of the last 3 periods, paid in 2 of them) less its slots still due this period, which are already held as installments (`inferCardBills`). A leftover within 2% of the usual bill is rounding between payments and is dropped. Before, turning purchases into installments changed the payment's note, so a bill already paid kept being held.
- **Analysis › Blocks** shows *From the plan to Safe to spend* for the running period: two routes to the same figure. *The money* (as on Home): the spending wallets minus each commitment, the planned saving included. *The plan* (as in Categories): "Left in budget", broken into Flexible left, Essentials and Fixed overspend (with their categories) and any other categories, minus each commitment but the saving (already outside the budget), plus the balance the period opened with; "other" (other wallets, income vs plan, timing) only when it doesn't add up (`planCheck`).
- **The Blocks hero follows Safe to spend** while the period runs: the chip carries Safe to spend (no repeat under "Still budgeted"): when Safe to spend is below what's still budgeted the chip says "Spend up to $X to keep the plan" (caution), or "$X past the plan already" (danger) below zero, with "Spending all still budgeted saves $Y" underneath (`planVerdict`). Spending every peso still budgeted only saves the plan when Fixed and Essentials kept to budget.

**Why:** Safe to spend counted only bills, installments, vaults and cards, so money the plan meant for Essentials and for savings looked spendable: on Dec 17 Home showed $ 543.759 while the budget had $ 372.890 left; now it shows $ 400.750 = $ 372.890 left + $ 27.860 December opened with. Holding both makes Safe to spend and the plan agree, and the check card names what's left when they don't.

## ADR-084 — Periodic purchases: detect, dismiss, set aside in a vault

**Decision:** Analysis › Blocks (running period) lists Essentials bought every one to four months and offers to set aside for them.
- **Detection** (`detectPeriodicPurchases`, pure): Essentials spending, plus tagged Fixed spending (`rowForBlock`: Fixed counts only by tag, since its notes are bills paid a few months at once, like Admin or the phone plan; Flexible isn't looked at), of the last 12 months in any wallet (ADR-030 category resolution). A row belongs to one purchase per tag and one for its note (`categoryId:#tag`, `categoryId:note`, accents and case ignored); rows within 7 days are one buy; buys under 30% of the median are top-ups and don't time it. Periodic = at least 3 buys, median gap 1.3–4.5 months, median buy ≥ $ 50.000, bought within the last two gaps (else it stopped), and not named by a budget item (a subscription). A tag and a note covering the same buys count once (more buys wins). Monthly set-aside = median buy ÷ the median gap rounded to whole months, the same cadence the vault's recurring expense gets, so the budget and the vault ask for the same amount.
- **Dismiss:** ✕ stores the key in `PeriodicPurchaseDismissal`; it's listed as "Not included" with Undo and never suggested again until undone. History stays.
- **Set aside** (`setAsidePeriodicPurchases`): the MANDATORY, RECURRING vault "Periodic purchases" (made if missing) gets one recurring expense per purchase (median buy, gap rounded to whole months, next ≈ last + gap, its category), and each category's "Periodic purchases" budget item grows by its monthly set-aside. Contributions are categorized per envelope (ADR-070/072), so the budget holds the set-aside every month and purchases paid from the vault don't count again. Planned saving drops by the total. Amounts are worked out again on the server. Purchases already in the vault (same name and category) aren't suggested again. Setting aside again brings back an archived vault's expense of the same name and category instead of adding a twin.
- **Archiving the vault** takes it all back: its recurring expenses stop (`active = false`), the "Periodic purchases" budget items go, and an archived vault holds nothing, so Blocks suggests the purchases again (unless dismissed). The archive dialog says so.

**Why:** Essentials ran over in the months these purchases landed and sat under budget in the others, where the difference stayed in Daily and went to Flexible. A monthly set-aside keeps it.

## ADR-085 — The Advisor pays purchases from a vault on one card

**Decision:** `propose_pay_from_vault` covers one or more purchases paid out of one vault (`payFromVault`, `planVaultPayment`).
- **Top-up:** only `total − balance`, never below 0, and only then is a wallet needed. It is recorded as ADR-045 does (categorized transaction + linked vault entry), under the paid expense's category, else the vault's, earmarked to the expense being paid. Several payments share it by what each lacks.
- **Purchases aren't logged as transactions.** Money in the vault was spending when it went in; a second record would count it twice.
- **Underfunded:** the card names the other expenses that lose coverage, and what each paid one has left for its next cycle. A warning, not a block; the top-up never grows to cover them.
- Items match the vault's recurring expenses by id or name. Two items on the same expense are one payment; an item matching none is a plain withdrawal and rolls nothing.
- The plan is worked out again on approval, in the same database transaction; if the top-up changed, nothing is written.
- **Undo** takes back payments, withdrawals, top-up and due dates together, while each payment is still its expense's latest.
- `propose_pay_recurring` is for expenses without a vault.

**Why:** The Advisor could only contribute from a savings account and pay one expense at a time, and nothing stopped it from also logging the purchases, so a purchase could leave the wallets twice.

## ADR-086 — Unanswered web cards come back after a reload

**Decision:** A `PendingProposal` with `channel` `web` (or `shortcut`, ingested for the web chat, ADR-089) and status `pending` is shown again when the chat loads (`restoreWebProposals`), right after its turn's reply, and works as before: approve, dismiss, category and batch edits.
- **`PendingProposal.fields`** stores the card's label/value lines at creation; batch edits rewrite them with the title. Older rows have none and show only the plain values in `params` (no ids, no nested data) under their title.
- **Dismiss is stored.** The web card used to change only on screen, leaving the row `pending`; it now calls `/api/proposals/resolve` like Approve.
- **Answers are logged.** That route writes `proposal_approved` / `proposal_dismissed` with channel `web` (`logProposalResolved`, shared with Telegram) once the resolve succeeds; before, only Telegram did (ADR-051), so the model saw web cards as never answered. No `rule_offer` is logged, because the web card doesn't show that offer.
- **Expiry:** a web card not answered in 7 days becomes `expired` on the next chat load. Its amounts and dates are stale by then, and cards dismissed before this change are still `pending`, so it also keeps most of those from coming back.
- **Clear history** expires the pending web cards too: nothing stays waiting where it can't be seen.
- **Telegram cards are left alone:** their buttons stay in that chat and don't depend on the web history.
- **Answered cards come back too,** with their outcome in place of the buttons (Approved, Dismissed, Approved then undone, Expired), as a record of what was decided. Only those since the oldest message shown, so a cleared conversation stays clear. Auto-records store no `fields` and stay out: their reply already says they were recorded. An answer given on another device reaches the open chat the next time it comes to the front.

**Why:** Web cards lived only in the page's state, so a reload dropped them while the row stayed `pending` with no way to approve or dismiss it.

## ADR-087 — Images over HTTP, and ingest delivered to the web Advisor

**Decision:** `POST /api/ingest` takes `{ text?, image?, deliverTo? }` and the web chat takes images.
- **`deliverTo`** is `"telegram"` (default, so the existing Shortcut is unchanged) or `"web"`: the turn runs on channel `shortcut` (`runTurnForWeb`), whose cards come back in the chat as in ADR-086.
- **Auto-record on web delivery** came with its notice (ADR-089); before it, such a purchase arrived as a card.
- **Images** are base64, with or without a data URL prefix or line breaks; the type is read from the bytes. HEIC is refused: the Shortcut converts to JPEG. The browser shrinks to 1568 px first. Bytes are never stored; the history keeps `📸 [image]` plus the text.
- **Forced tool call** for anything ingested and for a web image sent without text. A web image with text is free-form chat, so it isn't forced.
- **Arrivals:** the chat adds outside messages and cards when the app comes back to the front, and checks every 4 s (up to 2 min) while the last outside message has no answer. Its own messages are never reloaded, so sent images and answered cards stay on screen.

**Why:** Screenshots only worked through Telegram, and what the Shortcut sent there showed in the web chat without its card.

## ADR-088 — A card statement is paid from a wallet, not from the card's name

**Decision:** A batch from a card screenshot carries the paying wallet (`walletId`, picked from `walletOptions`) apart from `cardLabel`, which is only the card's name. Supersedes the "wallet = `cardLabel`" rule of ADR-034.
- **Default:** the first spending wallet (`listPayingWallets`: `isSpending` first, then sort order). The model passes `walletName` only when the user says which wallet pays; a name matching none blocks and lists the options.
- **On the card** the picker is "Paid from" (web and Telegram, `setWallet`). It used to list credit cards.
- **On approval** rows link to `walletId` and keep the card's name as their `wallet` text, so the ledger still says which card it was. Cards from before this have no `walletId` and use the default.

**Why:** The picker never offered debit/daily, and the wallet was resolved from the card's name. "Rappi" and "Nu" are both a card and a savings wallet, so a statement labelled "Rappi" would have come out of the Rappi wallet, while "RappiCard" landed in debit/daily only because nothing matched.

## ADR-089 — Push notifications for what waits in the web Advisor

**Decision:** After a web-delivered ingest turn, `notifyWebArrival` sends a push naming the cards to approve and what a rule recorded; tapping it opens the Advisor.
- **Fallback:** when no push service accepts it (no device, no keys, failure), the same text goes to Telegram. An accepted push can still be missed by a device that dropped it; the card waits in the chat either way.
- **Devices** are `PushSubscription` rows, turned on in Settings › Notifications. A 404 or 410 deletes the row; the settings page saves the device again whenever it opens.
- **Auto-record works on web delivery**, since the user is now told. Undo is "Undo last" in the chat. Typing in the web chat still gives a card.
- `public/sw.js` handles pushes only: no caching, no fetch handler.
- **Env:** `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY` (`npx web-push generate-vapid-keys`). Replacing them means turning notifications on again on each device.

**Why:** Without Telegram nothing said a card was waiting, and web cards expire after 7 days. On iPhone push needs the app on the home screen (iOS 16.4+), and its notifications can't carry Approve buttons.

## ADR-090 — Processor prefixes, history before the guess, and a category typed for a card already up

**Decision:** Three changes to how a single transaction card is drafted.
- **Processor prefixes:** the loose merchant key drops a payment processor's name in front of the merchant (`DLOCAL`, `DLO`, `DL`, `PAYU`, `PAYPAL`, `MERCADOPAGO`, `MERPAGO`), only when a space or `*` follows. "DLO UBER*RIDES" now matches an `UBER*RIDES` rule, and the history search starts at "UBER".
- **History before the model's guess** (amends ADR-061, where history was only the fallback): the card's category is a hashtag's default category, else the one the user gave this counterparty most often, else the model's guess, else the first category. The shortlist lists the history's categories first, then the model's guess. With no hashtag in the message, the card carries the tags found on at least half of this counterparty's past transactions (e.g. `#uber`). Batch cards keep ADR-061 as it was.
- **A category typed for a card already up** (after "Other…", or "that one is Going Out") goes through the `set_card_category` tool. It changes the newest pending transaction card (or the one named by id) in place, adding the category to its shortlist if missing, and logs `proposal_edited`. The web chat updates the card where it is; Telegram sends it again, and both messages answer the same card.

**Why:** A Nu notification for "DLO UBER*RIDES" (2026-12-21) matched none of three Uber rules and came out as Car, the model's guess, though every past Uber ride was Going Out with `#uber`; Going Out wasn't even on the shortlist. Typing the category after "Other…" drafted a second card while the first stayed pending, so approving both would have recorded the purchase twice.

## ADR-091 — MoneyLover history loaded once, by script, without moving balances

**Decision:** `scripts/import-moneylover-history.mjs` loads the full Debit Card and Savings exports (2022 to July 2026). It is a one-off beside the retired import (ADR-054), which files a whole export under one month and replaces that month's batch.
- **Balances don't move.** Rows are stored at UTC noon and must predate their wallet's `openingDate` (ADR-037). The script compares every wallet's balance inside the transaction, with the app's own rule, and rolls back if one changes.
- **Moves aren't spending.** Rows MoneyLover marks "Exclude from report" and transfers between own wallets get `isTransfer`; money lent to family goes to "Loans", also `isTransfer`. No `Loan` is created or linked: the loans in the app are the source of truth.
- **Categories:** Debit keeps its MoneyLover mapping, except card payments filed as Bills & Utilities, which go to Credit Cards. Savings has almost only "Withdrawal", so its category comes from the note.
- **Duplicates:** rows already stored are skipped (same amount, same day or one apart). A Savings expense with a similar one in Debit is imported and reported: these are payments split across the two wallets, not repeats.
- **Review:** `.scratch/moneylover/savings-review.csv` (git-ignored) lists every Savings row; edits there win over the rules.
- **The Advisor doesn't learn from it:** counterparty history (ADR-090) reads MANUAL rows only, since these categories came from rules, not from the user.
- Row ids are `mlh_` + a hash of the content, so a second run adds nothing and the import can be deleted by prefix.

**Why:** Yearly costs, what happens to each prima, and where savings went need more than the months the app had.

## ADR-092 — Home shows what needs you; yearly costs get planned; a split can pay

*Yearly costs and the salary split: replaced by ADR-093.*

**Decision:** Home keeps Available balance and Safe to spend, and below them only things to act on. Each one leaves the page once it's done and comes back when it needs the user again.
- **Off Home:** month snapshot (savings rate, variable burn, fixed %), wallets strip, vaults, obligations, spending and insights. The readings stay in Expenses, Trends, Vaults, Installments and Loans.
- **Payment lines:** an `IncomeAllocationRule` can be a payment (`name`, `appCategoryId`, fixed `amount`, `percent` 0) beside its vault and wallet lines. Approving records it as an expense from the landing wallet; `IncomeAllocation.transactionId` ties it to the receipt, so "Undo split" deletes it, and deleting the expense removes the tie. Percent lines follow what landed; payments keep their amount. The split can't move more than the income.
- **Yearly costs** (`lib/yearly-costs.ts`): expenses with the same note (accents, plurals and numbers ignored) whose gaps are all about 12 months, or about 6 with at least three times. A skipped year still counts, 18 months without it means it stopped, and the amount is the last year's average. Read from 48 months, 150,000 or more. A cost seen once is never called yearly. Essentials bought in 10 or more of the last 12 months (Supermarket, Pets) are left out: a note that shows up twice a year there is everyday shopping. Car is an Essential paid now and then, so its tax stays.
- **Where each is paid from:** a vault (the envelope vault already holding its category, else "Yearly costs"), each prima (a payment line, the default when its name says "prima"), or not planned (kept in `PeriodicPurchaseDismissal` under `yearly:`). Budgets aren't changed. A cost sent to a vault asks for money from the next financial month (`RecurringExpense.startsOn`): planning it late in a month would otherwise turn Safe to spend negative that same day.
- **Salary split:** a salary with no split gets a suggestion: what each envelope vault costs per month less what other splits already send it, then 5% into the first open-ended vault. "No split" stops it (`salary-split:`). Saved from Home, it applies from the next salary: ones already landed are recorded as received with nothing moved.
- **To do:** unpaid installments and bills; recurring costs due within 14 days (Pay when covered, Fund when short); vaults behind this month, unless a split still to land this month funds them; and the essential whose median month is over 10% above its budget.

**Why:** The percentages on Home led to no action. What does change the month is planning costs that come once a year and setting money aside when the salary lands. Mom's prima is paid straight from each prima, so an envelope for it would only add a step.

## ADR-093 — Costs that come back are covered by date, with whatever is spare

**Replaces** the monthly percentage for yearly costs, the suggested salary split and the Home yearly card of ADR-092, and the Periodic purchases card of ADR-084. Detection stays as those describe it.

**Decision:** One rule for spare money, wherever it comes from (what a month leaves, a prima, a bonus): first what's due before the next prima, soonest first; the rest is savings. The salary is for the month.
- **By date:** half-yearly and yearly costs ask for no monthly amount and change no budget. A vault's unassigned money covers its costs by date (`lib/vault-allocation.ts` `byDate`). Missing a month is fine: Home warns ("At risk") only when what's missing by some date no longer fits in the month ends left, at what a usual month leaves (median income minus budgets).
- **Out of each salary:** purchases every 1 to 4 months can't wait for a prima. Planning one sets `RecurringExpense.inBudget`: it keeps its monthly part and raises its category's budget by it; editing, unplanning or deleting it, or archiving its vault, takes that back.
- **Left over this month** (`lib/leftover.ts`): in the last 7 days, what the spending wallet holds, less what's still to pay, less a reserve. The reserve is read from the data, not fixed: what those same closing days cost in the last 6 periods, second-highest. Rounded down to 50,000. The user can change every amount, the reserve too.
- **An extra landing** (`lib/landing-plan.ts`; any income that isn't SALARY): payments first, then known costs until the next prima, then its vault and wallet lines, then savings (a transfer when it landed elsewhere). Its lines to recurring vaults no longer apply: the date does that. A line to a goal vault stops at what the goal lacks.
- **Paid from each prima** is offered only to half-yearly costs. A yearly one found as a payment line is flagged, since each prima would pay it.
- **One place to plan:** Blocks › Costs that come back (To plan, Planned, Not planned). Home's review opens the same rows with the same save. Every save and move has Undo.
- **Safe to spend:** money set aside from a spending wallet for a cost by date counts as this period's saving. Without it, moving the leftover would show as overspending.
- **Archiving a vault** takes its costs out of the plan and the recurring list (`active = false`); they wait in To plan with no vault chosen, unless another one already holds their category. Planning one again moves the money saved for it. "Put back" does the same when the cost's vault is archived.
- **A budget kept on purpose** is remembered as `budget:<category>:<amount>` in `PeriodicPurchaseDismissal`: asked again only if the budget changes.

**Why:** The big costs of the year are already paid with the primas. Asking for a share of every salary on top left nothing to save on paper and got skipped in practice. By date, 300,000 left in December goes to the birthday six days away instead of being spread over eleven envelopes. Unplanned is for emergencies, so nothing feeds it by default.

## ADR-094 — A vault is archived empty; giving money back is a refund, not income

**Decision:** A vault with a balance can't be archived until its money has somewhere to go: a wallet, or another vault. Undo brings back the vault, its money and its costs.

- **Where the money came from** (`lib/vault-money.ts`): withdrawals use up the oldest deposits, so the balance is made of the latest ones. Each part is `spent` (left a wallet as an expense, ADR-045), `earmarked` (taken off a wallet's balance with no expense) or `unsourced` (only written down).
- **Back to a wallet:** a `spent` part becomes a positive transaction linked to its vault entry, in the category it was set aside under. An `earmarked` part only goes back on the wallet's balance. An `unsourced` part leaves the vault and changes no wallet: giving it to one would invent money.
- **A refund lowers spending and is never income** (`lib/refunds.ts`: `incomeOf`, `spendOf`), in the analysis, Trends, Pace, ledger totals and Safe to spend. It counts in the month it happens. A category's own figure stops at 0 when the refund is larger; the month's total takes all of it.
- **To another vault:** a withdrawal and a deposit per source wallet, both naming it, so no balance changes and the money keeps its origin. Moving a planned cost between vaults does the same. The moved money counts as `earmarked`: if it's later given back, the wallet gets it but no category is lowered.
- **An archived vault gets nothing:** income splits skip its line, which stays in the landing wallet.
- **Deleting a refund** in the ledger puts the money back in its vault and brings the vault back.
- **The Advisor** has to ask where the money goes before it proposes archiving.

**Why:** The balance of an archived vault stayed in it with no way to see it or take it out, and Loans' net worth dropped by that much. As income, a refund would have raised the savings rate with money that was already the user's.

## ADR-095 — Planning saves only what's chosen; the month ahead counts only the user's part

**Decision:**
- **To plan starts empty.** Each cost shows its suggested vault as an offer ("Use it", or "Use all suggestions" for the ones still to choose). A save takes only the chosen costs; the rest stay in To plan. The same in Home's review. Replaces the preselected suggestions of ADR-093.
- **Coming up counts the user's own bills and installments** for the month that opens. A debtor's slots (`isForDebtor`, as in Safe to spend and Blocks, ADR-068) are named under the row and left out of its amount and of "Out".
- **The month opens its detail** (`monthDetail`, `MonthDialog`): bills, own installments and debtors' ones, line by line. Slots from earlier months still unpaid aren't in it: they're overdue, not due that month.

**Why:** Preselected suggestions meant that marking two costs as "Don't plan" also planned the other nine. And January showed 9,474,139 with no way to see what it was made of: 1,210,358 of it was Maria's and Javier's.

## ADR-096 — Push sends and budget changes leave a record

**Decision:**
- **`PushDelivery`** gets one row per send and device: start, duration, the service's host, its status code, Apple's `apns-id`, and the error when it failed. Never the endpoint, which is enough to address the device. A row that can't be written doesn't count as a failed send, so Telegram doesn't repeat the notice.
- **`BudgetChange`** gets one row when a budget item is created, deleted, or changes amount or type, with the value before and after. Renames alone log nothing. It has no relations, so it outlives the item and its category.
- **A Postgres trigger writes `BudgetChange`** (`log_budget_change`, migration `20261224190000`), not the app: budgets change from Settings, the cost plan, "Raise the budget", vault moves, their undos and scripts. Prisma's schema doesn't show triggers, so a migration that rebuilds `BudgetItem` must keep them.
- History starts with the migration; earlier changes were never stored.

**Why:** On 2026-12-24 a notice reached the phone only when a test push was sent, and nothing told a late send from a late delivery. Vercel's logs don't last long enough to look back. Budgets kept only their current amount, with no way to see when they went up.

## ADR-097 — A hashtag typed for a card already up, and no claimed change without the call

**Decision:** Extends ADR-090.
- **`set_card_category` takes `tags`.** A tag's default category goes on the card, ahead of a category name, as when drafting; the tag is added to the card. A tag without a default keeps the card's category. A name matching no category or tag changes nothing and returns the real ones, so the model can fix a typo or ask.
- **"The card now says"** is the fixed phrase after a successful change. `isUnbackedProposalClaim` catches it, and close variants, when no tool ran.
- **The web chat gets the forced retry too.** The reply is sent once, after that check, instead of as the loop ends. Nothing is lost: it was never streamed token by token. Before, a false claim was already on screen when it was caught.

**Why:** On 2026-12-25 "#restarurants" got "The card now shows the category as Restaurants" with no tool call. The card stayed on Variable Expenses, and Restaurants is a tag (Going Out), not a category.

## ADR-098 — A rule still matches a misread name, or one written only in the note

**Decision:**
- **I and L are one letter** in the loose key that compares MERCHANT/SENDER rules and the counterparty history (`counterpartyMatchKey`). Stored values don't change.
- **A transfer with an account number and no name** tries its note as the name, so a rule can match its start. Without an account number the note never picks a rule. The prompt also asks for both the number and the name.

**Why:** On 2026-12-26 a transfer to MARIA NELLY CORRALES OSORIO came out as a Family card, though a rule files it as Supermarket with `#fruver`. The rule was saved from a misread name ("CORRAI ES"), and the model passed only the account number.
