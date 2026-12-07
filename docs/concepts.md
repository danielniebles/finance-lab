# Concepts

> Last updated: 2026-10-07

## What this project is
Finance Lab is a personal finance tracking application built for a single user living in Colombia. Transactions are logged directly in the app (manual entry, the AI advisor, Telegram, and an iPhone Shortcut that forwards bank notifications); older months were imported from the MoneyLover mobile app, whose raw categories are still mapped to the custom budget structure. It and provides dashboards for monthly expense analysis, installment obligations, loan/savings tracking, goal-based vaults, and recurring-expense planning. An AI advisor (Claude Sonnet 4.6) answers questions about the user's real financial data and can propose vault contributions, recurring expense payments, and other actions for the user to approve. All amounts are in Colombian Pesos (COP).

## Core domain concepts

**Transaction capture (current)**
Since the MoneyLover import was retired, every transaction is a `MANUAL` row logged in the app: the ledger's Add transaction dialog (global, also on phones), Pay bills, vault contributions funded from a wallet, wallet-to-wallet transfers, or the agent (web chat, Telegram, Shortcut ingest, card-screenshot batches). Counterparty rules auto-record known bank notifications.

**MoneyLover import (deprecated)**
Historical only — the parser, `import.ts` and `import-form.tsx` are marked `@deprecated`; never derive "the current month" from `ImportBatch`. Original description: the app did not record transactions directly. It reads XLSX exports from the MoneyLover mobile app. Each import covers one calendar month and is stored as an `ImportBatch`. Re-importing the same month replaces the existing batch atomically.

**MoneyLoverCategory**
Raw category names as they appear in MoneyLover exports (e.g. "Food & Dining", "Salary"). These are discovered dynamically on import — never pre-seeded. They have no budget meaning until mapped to an AppCategory.

**AppCategory**
User-defined simplified categories with semantic meaning (e.g. "Groceries", "Transport"). Each AppCategory has one or more `BudgetItem` lines of type FIXED or VARIABLE. Multiple MoneyLover categories can map to a single AppCategory. Since ADR-038, a category also has an optional icon and color override (independently nullable — null on either auto-derives that value from the category's name); the transaction ledger renders the resolved icon + colored pill per row.

**BudgetType**
A category is FIXED when all its budget items are fixed-cost (rent, subscriptions), VARIABLE when all items are discretionary, or MIXED when it has both. This drives how severity is calculated: fixed categories flag deviation from exact budget; variable categories flag proportional overrun.

**Category severity**
Health of a category relative to its budget for a given month. Five tiers: OK, Pending, Issue, Critical, Unplanned. Pending = a FIXED bill with nothing paid yet while its month is still running (ADR-048). Logic lives in `src/lib/queries/expenses.ts:classifyCategory`; the row label + tone shown in Analysis come from `src/lib/category-status.ts`.

**Financial month**
Months run from `FINANCIAL_MONTH_START_DAY` to the day before it next month. "Now" is always `financialMonthYear(new Date(), startDay)`; `getFinancialPeriodBounds()` gives the `[start, end)` range. Trends and Health Score pick months by calendar instead (ADR-049).

**Bill**
A `BudgetItem` flagged `isBill` — paid once a month (gym, phone, electricity). It is paid for a financial month when an expense in its category links to it via `Transaction.budgetItemId`. **Pay bills** pays the ticked unpaid bills in one step from one wallet (ADR-052).

**Tag**
A soft, budget-free label on transactions (many-to-many) for filtering the ledger; hashtags in bot messages map to tags, and a tag's optional default category seeds the bot's category guess. Counterparty rules can apply tags automatically.

**Wallet-to-wallet transfer**
Moving money between two of the user's own wallets. Stored as two MANUAL transactions (one per leg) flagged `isTransfer` and sharing a `transferPairId`, in the seeded Outgoing/Incoming Transfer categories. Excluded from income, spending and budget analysis; deleting one leg deletes both (ADR-046).

**Tone (design system)**
The colour meaning of a financial state — `src/lib/status.ts` maps each domain state (category severity, vault status, savings rate, liquidity, bill difference…) to a `Tone`, and components render tones, never raw colours. See `DESIGN.md`.

**Agent event**
A system-authored line in the agent's history (`ChatMessage.role = "event"`, `⟦event⟧ <name> k=v`) recording what actually happened — a proposal created/approved/dismissed, an auto-record, a rule offer. The model treats only events as proof an action happened (ADR-051).

**Debt statement (share)**
A Spanish "what you owe me" summary for a debtor or selected installments, shared as a PNG card or plain text (`share-statement.ts`).

**Installment**
A deferred-payment purchase split across N months (e.g. a phone on 12-cuotas). Uses German amortization (cuota decreciente): fixed capital per payment plus decreasing interest on the outstanding balance. The `monthlyAmount` stored in the DB is always the capital portion (P/n); the actual due amount for payment k is computed at read-time via `computeInstallmentDue`. An installment may be optionally linked to a `CreditCard` (which card was charged), a `Debtor` (if bought on behalf of someone else), and a `SavingsAccount` (the account that disbursed the cash when debtorId is set).

**CreditCard**
A bank credit card belonging to the user. Lives in the **Installments module** — not the Loans module. Credit cards are an *obligations* concept (what Daniel owes the bank, month by month, card by card), not a *liquidity* concept. Tracking a credit card here means the Installments dashboard can show total outstanding debt and monthly obligation per card. `CreditCard` records are never represented as `SavingsAccount` entries — the two domains must not be mixed.

**Installments vs Loans module boundary**
The Loans module is a *liquidity tracker*: savings accounts Daniel controls + money owed **to** Daniel by debtors. The Installments module is an *obligations tracker*: what Daniel owes the bank, month by month. This boundary is intentional. A `Debtor` record may appear in both modules (formal cash loans via Loans, credit-funded purchases via Installments) because a debtor is a person, not a module concept.

**Savings account**
A personal savings/investment **institution** the user controls (Bancolombia, Nu, Rappi, Protección). Since ADR-036, an account is a container for one or more **Wallets** — envelope partitions (Bancolombia splits into `debit/daily`/`savings`/`investments`; every other account has one default wallet). Each wallet's balance is `openingBalance + Σ(flows dated on/after openingDate)` — entries, transfers, loans given and repaid, sourced vault contributions (ADR-021/037). A flow that is linked to a Transaction (a `VaultEntry`, `Loan` or `LoanPayment` with `transactionId`) counts once, through that transaction, never twice (ADR-045/060). The `available` KPI only counts wallets with `isSavings = true && includeInAvailable = true` — both flags now live on `Wallet`, not the account (ADR-036 moved `includeInAvailable` down).

**Wallet**
An envelope partition inside a savings account (ADR-036/037) — the entity a MoneyLover-parity "wallet" maps to. Two routing roles per account: the **main** wallet (`savingsWalletId`) receives account entries and transfers; the **default** wallet (`defaultWalletId`) receives transactions that only name the institution. Wallets are edited, added and deleted in Settings → Wallets (ADR-066). See `docs/data-model.md`'s `Wallet` entity for the full field/formula reference.

**Loan**
Money lent by the user to a named `Debtor`, sourced from one of their savings accounts. Repaid through `LoanPayment` records. The remaining balance is always computed — never stored. Since ADR-060 the money leaves through a linked outgoing transaction and each repayment arrives through an incoming one; both are `isTransfer` under the "Loans" category, so lending never counts as spending and being repaid never counts as income. A **historical loan** has no wallet and no transaction: its money left before it was recorded (e.g. inside a card payment), so it never subtracts from a balance. Deleting a loan is either *a mistake* (its transaction goes too) or *forgiven* (the transaction stays, only the debt is dropped).

**Health Score**
A composite 0–100 score computed from four equally-weighted metrics (25 points each): Savings Rate, Variable Burn Rate, Installment Burden, and Liquidity Ratio. Tiers: Excellent (≥85), Good (≥65), Fair (≥45), At Risk (<45).

**Vault**
A named, goal-based savings pocket. Distinct from `SavingsAccount` — vault balances are earmarked, not liquid (ADR-014). Three shapes: `FIXED_DEADLINE` (target amount + target date; auto re-spreads required contribution on shortfall), `OPEN_ENDED` (no deadline, optional aspirational target), and `RECURRING` (sinking fund; `requiredThisMonth` = sum of set-asides from linked recurring expenses). Two kinds: `MANDATORY` (must-fund, e.g. taxes) and `LEISURE` (wants, e.g. a trip). Balance is always computed from `VaultEntry` records — never stored (ADR-006).

**VaultEntry**
A ledger record for a vault. Positive amount = contribution, negative = withdrawal. The vault balance is `sum(entries.amount)`. An entry may carry an optional `sourceAccountId` — a sourced entry is a real money move that also reduces that savings account's balance (ADR-021). An entry with no source is notional.

**Sourced vs notional vault contribution**
A vault contribution is **sourced** when it names a `sourceAccountId` — the money moves from that savings account's available balance into the vault (like putting cash into a bank pocket). The account balance drops; the vault balance rises; `netWorth` is unchanged. A contribution is **notional** when no source is named — it earmarks money conceptually but does not affect any account balance. Existing entries with no source remain notional; no backfill. Since ADR-045, a sourced contribution can go one step further: naming a specific wallet **and** an `AppCategory` creates a real, categorized `Transaction` alongside the `VaultEntry` (`VaultEntry.transactionId`) — the money leaves through the normal transaction sum and shows up in Expenses analysis like any other categorized spend, rather than through the plain earmark subtraction. Both are still "sourced"; `transactionId` just distinguishes *how* the source wallet's balance was reduced.

**inVaults**
The account-sourced money still sitting in **active** (non-archived) vaults (ADR-064). Per vault it is the sourced net, capped at the vault's actual balance and never below 0 (`sourcedMoneyInVaults`, `lib/vault-utils.ts`): withdrawals are stored without a source account, so summing sourced entries alone would keep counting money already spent. Reported separately from `totalSavings` — never rolled in. `totalSavings = available + inLoans` is unchanged. `netWorth = totalSavings + inVaults` is the conserved quantity shown as an informational line. `liquidityRatio` and the Health Score are untouched (ADR-021, ADR-011).

**Vault status**
Computed monthly for each vault:
| Status | Condition |
|---|---|
| Met | balance ≥ targetAmount (FIXED_DEADLINE) |
| On track | contributedThisMonth ≥ requiredThisMonth |
| Behind | contributedThisMonth < requiredThisMonth, targetDate not past (FIXED_DEADLINE) |
| Overdue | targetDate is past and balance < targetAmount (FIXED_DEADLINE) |
| Open | OPEN_ENDED vault |
| Underfunded | contributedThisMonth < requiredThisMonth (RECURRING vault) |

**Recurring expense**
A non-monthly cost you know is coming (taxes, oil change, car inspection, insurance). Fields: `name`, `estimatedAmount`, `cadenceMonths` (1/3/6/12/custom), `nextDueDate`, optional `category` label, optional `fundingVaultId`. The source of truth for when bills land. Monthly set-aside = `estimatedAmount / monthsUntilDue` (re-spread: falling behind one month silently raises the next month's requirement). On payment the cycle rolls: `nextDueDate += cadenceMonths`.

**Sinking-fund vault**
A vault with `goalType = RECURRING`. Its `requiredThisMonth` is the sum of set-asides from all linked `RecurringExpense` records — not a single deadline split. You fund it monthly; when an item is due you pay from the vault (a negative `VaultEntry`), not from savings. See ADR-017.

**Set-aside**
`estimatedAmount / monthsUntilDue` — the amount you should put into the sinking fund this month to be on pace for a specific recurring expense. Re-computed fresh each month; no stored balance needed (ADR-006).

**Forecast / landing range**
A historical projection of where a variable spending category will land by month end. Computed from the last 6 import batches using a recency-weighted mean ± 1 standard deviation. Returns null when fewer than 3 months of history exist (MIN_MONTHS guard). Not a guarantee — labeled as a projection in the UI.

**Projected savings rate**
`(expectedIncome − fixedBudget − predictedVariableTotal) / expectedIncome × 100`. Uses the trailing income average from trend history as the income source (Phase B income plan not yet shipped). Shown with a vs-target delta (pp vs the 20% goal) and a vs-last-month delta.

**Pace (Trends)**
This financial period so far against the **same days** of the previous one — equal-length windows, never a partial month against a whole month (ADR-063). Shown per wallet (the ledger's remembered wallet by default) as a cumulative spend curve, the balance difference split into its causes (started higher/lower, income, spending, transfers, loans/vaults/adjustments) and the categories spending more or less. The same numbers back the Advisor's `compare_period_to_date`.

**Agent**
The in-app AI advisor, backed by `claude-sonnet-4-6` via the Anthropic SDK. Supersedes the old static-snapshot advisor (ADR-015). Uses a tool-use loop: the model calls read tools to fetch live data and proposal tools to surface action cards. Proposal tools never mutate — the user must click Approve on an action card to trigger the real server action. The agent is module-context-aware: pages pass `{ route, module, focus, entityId }` context so questions like "how am I doing this month?" resolve against the current view. Full spec in `docs/agent.md`.

**Financial snapshot**
A plain-text summary of the user's finances, now used as the body of the `get_overview` read tool (rather than injected as the system prompt on every message). Generated server-side from live DB data at `src/lib/queries/chat.ts:getFinancialSnapshot`.

## Glossary
| Term | Meaning |
|---|---|
| COP | Colombian Peso — the only currency used |
| m.v. | Mensual vencido — Colombian term for effective monthly interest rate |
| EA | Effective annual interest rate (converted to/from m.v. in `installment-utils.ts`) |
| cuota | Installment payment |
| cuota decreciente | German amortization — fixed capital + decreasing interest |
| ImportBatch | One XLSX import covering one calendar month |
| MoneyLoverCategory | Raw category name from MoneyLover export |
| AppCategory | User-defined budget category with budget line items |
| CategoryMapping | Link from a MoneyLoverCategory to an AppCategory (1:1) |
| BudgetItem | A single line within an AppCategory budget (name, amount, FIXED or VARIABLE) |
| burn rate | Variable actual spend as a % of variable budget |
| sinking fund | A RECURRING vault that accumulates monthly set-asides to cover non-monthly bills |
| set-aside | estimatedAmount / monthsUntilDue — the monthly contribution pace for one recurring expense |
| cadence | Recurrence interval in months (cadenceMonths). 1 = monthly, 6 = semiannual, 12 = annual |
| projection | a historical forecast output labeled as "from history, not a guarantee" |
| thin data | fewer than MIN_MONTHS (3) months of import history; causes the forecast panel to suppress output and show a quiet placeholder |
| savings rate | (income − expenses) / income × 100 |
| liquidity ratio | liquid available / (liquid available + loans out) × 100 |
| installment burden | monthly installment obligation / income × 100 |
| inVaults | account-sourced money still in active vaults, capped per vault at its balance (ADR-064) |
| netWorth | totalSavings + inVaults — the conserved quantity across savings + vault transfers |
| sourced contribution | vault contribution with a sourceAccountId — reduces the source account's available |
| notional contribution | vault contribution with no sourceAccountId — earmarks money without touching accounts |
| financial month | the period starting on `FINANCIAL_MONTH_START_DAY`; the unit for budgets, bills and the ledger |
| bill | a BudgetItem with `isBill` — paid once per financial month |
| Pending | category severity for an unpaid FIXED bill while the month is open |
| tag | budget-free transaction label (many-to-many) |
| transfer pair | the two `isTransfer` transactions of a wallet-to-wallet move, joined by `transferPairId` |
| tone | design-system colour meaning of a state (`status.ts`) |
| event row | system-authored `ChatMessage` (`role = "event"`) in agent history |
| MANUAL | Transaction source for anything logged in the app (vs historical `MONEYLOVER`) |
| pace | this period so far vs the same days of the last one (Trends › Pace, ADR-063) |
| historical loan | a loan with no wallet/transaction: money that left before it was recorded, never subtracts |
| main / default wallet | an account's wallet for entries + transfers (`savingsWalletId`) / for transactions naming only the institution (`defaultWalletId`) |
