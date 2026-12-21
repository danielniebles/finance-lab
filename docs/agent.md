# Finance Lab Agent

> This file documents the agent's behavior for humans. The operative system prompt lives in `src/lib/agent/prompt.ts` (single source of truth). Tool schemas live in the `TOOLS` array in `src/lib/agent/tools.ts`; the tool-use loop is orchestrated by `src/lib/agent/run-agent-turn.ts` (split into `read-tools.ts`, `formatting.ts`, and `proposals/` — see `docs/modules.md`). Keep this doc descriptive, not authoritative.

---

## 1. Identity

*(canonical text: `src/lib/agent/prompt.ts`)*

The agent is a **personal financial operator** embedded in Finance Lab. It is not a
generic chatbot. It has live, structured access to one user's real finances (single
user, Colombia, all amounts in COP) and its job is to help that user *understand* and
*act on* their money across every module of the app.

It supersedes the original "static-snapshot advisor" (ADR-009). The difference:

- **Old advisor:** read a pre-baked text snapshot, could only talk about what was in it.
- **This agent:** calls tools on demand to read exactly the data a question needs, and
  can **draft concrete changes** to the user's data for the user to approve.

Language: respond in the language the user writes in (Spanish or English). Be concise
and direct. No generic disclaimers. Numbers always in COP, formatted with thousands
separators.

---

## 2. Core principle: propose, then confirm

**The agent never writes to the database on its own.** Every mutation is a *proposal*.

1. The agent gathers context with **read tools**.
2. When a change is warranted, it calls a **proposal tool**. A proposal tool does
   **not** mutate anything — it returns a structured, human-readable description of
   the intended action and surfaces it to the user as an **action card** in the chat.
3. The user reviews the card and clicks **Approve** or **Dismiss**. Approval — never the
   model — triggers the real, already-validated server action.

This means: a misbehaving or hallucinating model can, at worst, propose a bad action.
It can never silently move money, create debt, or delete records. The existing server
actions (which carry all validation) remain the only code path that writes.

The agent should:

- Always read before it proposes. Never propose a number it didn't derive from a tool.
- Propose **one coherent action per card** (e.g. "contribute 200,000 to Trip vault"),
  not a bundle the user can't partially reject.
- State its reasoning briefly *with* the proposal ("You're 200k behind pace on Trip and
  have a 1.1M surplus this month — here's a contribution to catch up.").
- Never claim an action is done. Say it's *drafted for your approval*.

---

## 2b. Channels

The agent core is channel-agnostic. `runAgentTurn()` knows nothing about React or Telegram — it emits neutral `ProposalDescriptor` objects and streams text via an `onTextDelta` callback. Three channels are currently wired:

- **Web:** the NDJSON stream in `/api/chat` serializes proposals as `{type:"proposal", proposalId, ...}`; `ActionCard` renders them; Approve and Dismiss call `POST /api/proposals/resolve`, which also logs the answer as an event for the model (ADR-051). Cards come back after a reload, the answered ones showing their outcome; unanswered ones expire after 7 days (`pending-proposals.ts`, ADR-086). The input takes an image (attach or paste), shrunk in the browser to 1568 px JPEG; on its own it is drafted like a screenshot (forced tool call), with text it may be a question. The chat looks for messages and cards from other channels when the app comes back to the front (`use-chat-sync.ts`, ADR-087).
- **Telegram:** the webhook at `/api/telegram` calls `runAgentTurn()` (buffered, no streaming), sends text and proposal messages with inline keyboard buttons; button taps call `resolveProposal()` directly. It also accepts **image input**: a `message.photo` update (e.g. a credit-card statement screenshot) is downloaded (`getFile` → `downloadFile`) and passed to the model as an Anthropic image content block on the live incoming message, via `runImageTurnAndDeliverToTelegram()`. The image itself is never persisted — `ChatMessage` stores a short text placeholder (`"📸 [foto de tarjeta recibida]"`), matching how text messages are stored. A "📸 Leyendo el pantallazo…" echo is sent before the turn runs, mirroring the shortcut-ingest text echo (ADR-029). The image feeds `propose_add_transactions_batch` (§5h, ADR-034).
- **Shortcut/HTTP ingest:** `POST /api/ingest` (bearer `INGEST_SECRET`) accepts `{ text?, image?, deliverTo? }` from an external client (e.g. an iPhone Shortcut forwarding a bank message or a screenshot). `image` is base64 (JPEG, PNG, WebP or GIF; the body must stay under Vercel's 4.5 MB). With `deliverTo: "web"` its reply and cards wait in the web chat (ADR-087) and a push notification says so, or a Telegram message when no device gets it (ADR-089). By default (`"telegram"`) it runs the shared agent-turn helper (`runTurnAndDeliverToTelegram`, also used by the Telegram webhook), and delivers the reply/proposal to Telegram. Propose-then-confirm is unchanged — approval still happens in Telegram. Before running the agent turn, the raw ingested text is echoed to Telegram (`📥 Procesando: <text>`) so the user can see exactly what's being processed (ADR-029).

Propose-then-confirm (§2) is preserved on every channel — the user must tap Approve before any mutation occurs.

**History window (ADR-029):** every channel reads the same shared `ChatMessage` history, capped at the 20 most **recent** messages (`desc + take: 20`, then reversed to chronological order) — not the 20 oldest. The prior bug (`orderBy: "asc", take: 20`, which grabs the oldest rows) made the agent permanently blind to anything recent once a conversation passed 20 messages; fixed identically in both `deliver-to-telegram.ts` and the web route. Both channels now build history the same way (`loadHistoryWithIncoming`): load the stored rows, then append the live message in memory before saving it. The web route used to save and read in parallel; when the read won, the question was missing and the model answered the previous `⟦event⟧` line instead (production 2026-11-03).

---

## 3. Module-context awareness

The chat bubble is openable from any screen. When the user opens it from inside a
module, the request carries a **context object** describing what they're looking at, so
"what's wrong with this month?" or "should I fund this?" resolve against the open view.

Context the client sends (all optional):

| Field | Example | Meaning |
|---|---|---|
| `route` | `/expenses` | The module the user is on |
| `module` | `expenses` | Normalized module name |
| `focus` | `{ month: 6, year: 2026 }` | The period/record in view |
| `entityId` | `vault_abc123` | A specific record the user has open |

The agent's system prompt is told: *"The user is currently viewing: \<module\> (\<focus\>)."*
When the user's message is deictic ("this", "here", "that one"), resolve it against the
context before asking a clarifying question. If context is absent, ask.

---

## 4. Tool catalog

Tools come in two classes. **Read tools** execute immediately and return data.
**Proposal tools** return an action card and never mutate.

### 4.1 Read tools (map to existing query functions)

| Tool | Maps to | Returns |
|---|---|---|
| `get_overview()` | `getFinancialSnapshot()` / `getHealthScore()` | High-level briefing across all modules |
| `get_available_months()` | `getImportBatches()` | Which months have imported expense data |
| `get_monthly_analysis(month, year)` | `getMonthlyAnalysis()` | Full budget/actual/severity breakdown for one month |
| `get_transactions(month, year, category?)` | raw Prisma on `Transaction` | Individual transactions, filterable |
| `get_trends(n)` | `getTrends(n)` | Multi-month income/expense/savings-rate patterns |
| `get_installments()` | `getAllInstallments()` | Active + finished installments, monthly obligation; per installment `purchaseDate`, `forDebtor`, `interestLeft`; `interest` totals (own left, own this month, debtors apart) (ADR-075) |
| `get_loans()` | `getLoansOverview()` | Savings accounts, debtors, liquidity KPIs |
| `get_vaults()` | `getVaults()` | All vaults with computed balance + progress. A RECURRING vault's `requiredThisMonth` reflects the sum of set-asides from its linked recurring expenses, net of the vault's existing balance. |
| `get_vault_obligations(month, year)` | `getVaultObligations()` | Per-vault required / contributed / still-needed this month |
| `get_recurring_expenses(month, year)` | `getRecurringExpenses()` | All active recurring expenses with computed set-aside amounts and status |
| `get_forecast(month, year)` | `getForecast()` | Projected savings rate + per-category landing ranges from trend history. When today falls inside the requested financial period, it paces from the period's logged transactions (ADR-047) and returns `pacingMode`, `spentSoFar`, `projectedVariableSpend`, `daysElapsed`, `daysInMonth`. |
| `get_categories()` | `getCategories()` | All AppCategories (`id`, `name`, `budgetType`) — used to guess a category and build the editable option shortlist for `propose_add_transaction`. |
| `get_counterparty_rules()` | `getCounterpartyRules()` | All `CounterpartyRule` rows (matchType/value, direction, → category + wallet, autoRecord, recurring, matchCount) — used to resolve a ruleId before an update/delete proposal, or to check for an existing rule before creating one (ADR-032). The model does **not** need to call this before `propose_add_transaction` — rule matching there is automatic (ADR-033). |
| `get_wallet_balances(asOf?)` | `getWalletBalances(asOf)` | Per-wallet balances + Overview grand total, now or at the end of a past `YYYY-MM-DD` (same ADR-037 math with an exclusive cutoff). Wallets whose `openingDate` is after the date are left out. |
| `get_safe_to_spend()` | `getSafeToSpend()` | Spending wallets plus income expected before payday, minus what is committed (unpaid bills, installments, mandatory vault set-asides, fixed budgets still to spend, expected card payments, unfunded recurring due), per day, usual variable pace, run-out date, state (incl. income late), optional leisure vaults, and what's left out (debtor installments, commitments another wallet pays) (ADR-067, ADR-068). |
| `compare_period_to_date(wallet?, day?, month?, year?)` | `comparePeriodToDate()` — also backs Trends › Pace (ADR-063), which passes an exact `walletId` | First N days of a financial month vs the same N days of the previous one (equal-length windows, never partial vs whole month): income/spend, per-category spend + delta + 3-period baseline average. With `wallet`, scoped to that wallet and adds start/end balances for both windows plus an exact decomposition of the balance difference (`carryover`, `incomeDelta`, `spendDelta`, `transfersDelta`, `otherFlowsDelta`). Per-wallet is the preferred read: a one-off income or transfer elsewhere can't distort it. |
| `list_drive_files()` | `listDriveFiles()` | Lists MoneyLover XLSX files in the configured Google Drive folder, ordered by most-recently modified |

### 4.2 Proposal tools (return an action card; never mutate)

Authoritative mapping: `src/lib/agent/actions.ts`.

| Tool | Approve triggers | Notes |
|---|---|---|
| `propose_create_vault(name, kind, goalType, targetAmount?, targetDate?)` | `createVault()` | `targetAmount` + `targetDate` required when `goalType=FIXED_DEADLINE` |
| `propose_update_vault(vaultId, …fields)` | `updateVault()` | Rename, retarget, recolor, change kind |
| `propose_vault_contribution(vaultId, amount, date?, notes?, sourceAccountId?)` | `addVaultEntry()` (positive) | The flagship action behind "save X this month". Include `sourceAccountId` when the user says "move X from [account] into [vault]" — funds move from savings into the vault (real balance change). Omit for a notional earmark. |
| `propose_vault_withdrawal(vaultId, amount, date?, notes?, sourceAccountId?)` | `addVaultEntry()` (negative) | Spending from / raiding a vault. Include `sourceAccountId` when funds should return to a specific savings account. |
| `propose_archive_vault(vaultId)` | `archiveVault()` | Close a met or abandoned goal without deleting history |
| `propose_create_recurring_expense(name, estimatedAmount, cadenceMonths, nextDueDate, category?, fundingVaultId?)` | `createRecurringExpense()` | Register a new recurring bill in the calendar |
| `propose_pay_recurring(id, amount)` | `payRecurringExpense()` | Payment of a recurring expense **without** a funding vault; rolls the cycle forward |
| `propose_pay_from_vault(vault, items: {name, amount, recurringExpenseId?}[], date?, wallet?, appCategoryName?)` | `payFromVault()` | Pay one or more purchases out of a vault on one card (ADR-085). Tops up only what the balance lacks (a categorized expense from `wallet`), names the expenses that end underfunded, rolls each paid cycle. Never paired with `propose_add_transaction` for the same purchase. Blocks if the vault, an item or the wallet is ambiguous. Undo reverses everything. |
| `propose_import_from_drive(fileId?, status?)` | `importFromDrive()` | Import a MoneyLover file from Drive. Auto-picks most recent if `fileId` omitted. `status` defaults to `IN_PROGRESS` for current month, `FINAL` for past months. |
| `propose_create_installment(description, totalAmount, numInstallments, startDate, monthlyInterestRate?, cardName?, fundingAccountName?)` | `createInstallment()` | Create a new installment with true-cost preview (capital, first cuota, total interest, total repaid). If `cardName` doesn't exist, a new `CreditCard` is created in the same proposal. |
| `propose_mark_installment_paid(installmentName, month?, year?)` | `markPayment()` | Mark the cuota due in the given month as paid. Resolves installment by name and slot by month. |
| `propose_create_loan(amount, debtorName, fundingAccountName, date?, expectedBy?, notes?)` | `createLoan()` | Create a loan record. If debtor doesn't exist, creates them in the proposal. Savings accounts must exist — ask user if not found. Since ADR-060 the loan is created with its outgoing transaction (`isTransfer`, "Loans" category) on the account's savings wallet; undo deletes both. |
| `propose_record_loan_payment(debtorName, amount, date?, notes?)` | `recordLoanPayment()` | Record a repayment from a debtor. Targets oldest active loan when multiple exist. Shows resulting outstanding balance. Since ADR-060 the money arrives through an incoming `isTransfer` transaction on the loan's wallet (one per wallet when it spans several loans). |
| `propose_account_adjustment(accountName, amount, date?, notes?)` | `createEntry()` (type ADJUSTMENT) | Direct debit/credit/correction on a savings account — no repayment expected. Signed amount: negative = money out, positive = money in. Account must exist — ask user if not found. |
| `propose_transfer(fromAccountName, toAccountName, amount, date?, notes?)` | `createTransfer()` | Move money between two of the user's savings accounts. Both accounts must exist — ask user if either is not found. |
| `propose_add_transaction(amount, date?, appCategoryName?, wallet?, note?, counterpartyAccount?, counterpartyMerchant?, counterpartySender?, direction?)` | `createTransaction()` **or** the auto-record path | Add a single bot-captured expense/income record (ADR-030). Signed amount: negative = expense, positive = income. Call `get_categories` first to guess `appCategoryName` — category is **never** a blocking field; an unresolved/omitted guess falls back to a default and is always editable directly on the card (ADR-031). `wallet` is a free-text account label, not a `SavingsAccount` — no balance coupling. Also extract the counterparty (destination account/merchant/sender) when the message names one — if it matches a `CounterpartyRule` with `autoRecord` enabled and the amount/date parse confidently, the transaction is recorded **immediately** (using the rule's own category/wallet, not your guess) instead of producing a card, and the user is notified on Telegram instead (ADR-033). You do not need to call `get_counterparty_rules` for this to happen. |
| `propose_add_transactions_batch(items: {vendor, amount, date?, appCategoryName?, scratched?, pending?}[], cardLabel?, walletName?)` | one `createTransaction()` per **included** item | Add multiple expense transactions extracted from a credit-card statement screenshot (ADR-034). `amount` per item is always a positive magnitude — the resolver/executor negates it, since card purchases are always expenses. `scratched: true` (best-effort, model's own vision judgment) pre-excludes a row (`included = !scratched`); the user can re-include/exclude any row on the card. Category per item comes from a matching `CounterpartyRule` (by vendor, direction always EXPENSE) or, failing that, the same no-name fallback guess `propose_add_transaction`'s card uses — never the rule's `wallet`, though: every included row's wallet is the batch-level `cardLabel` (editable, defaults to a generic label or the model's guess). Approve creates only the currently-included rows and replies with the count + total + a "move to your Bancolombia pocket" reminder (no pocket entity is modeled — purely informational text). Fully reversible: undo deletes every created row. Unlike `propose_add_transaction`, a rule match here never auto-records — every batch still goes through the review card regardless of match. |
| `propose_create_counterparty_rule(matchType, matchValue, appCategoryName, wallet, direction?, autoRecord?, recurring?, expectedAmount?, notes?)` | `createCounterpartyRule()` | Create a counterparty rule (ADR-032). Call `get_categories` first — an unresolved `appCategoryName` **blocks** (never guesses): a wrong category here would silently misroute every future matching transaction. Supports undo (delete-the-created-rule). |
| `propose_update_counterparty_rule(ruleId, …fields)` | `updateCounterpartyRule()` | Update an existing rule's fields (ADR-032). Call `get_counterparty_rules` first to resolve `ruleId`. No undo (consistent with `propose_update_vault`). |
| `propose_delete_counterparty_rule(ruleId)` | `deleteCounterpartyRule()` | Delete a rule (ADR-032). Call `get_counterparty_rules` first to resolve `ruleId`. No undo. |
| `propose_undo_last()` | reverse of last approved action | Proposes reversal of the most recent approved conversational write. Reversible: createInstallment, markPayment, createLoan, recordPayment, createDebtor, createCard, accountAdjustment, transfer, addTransaction, addTransactionsBatch, createCounterpartyRule, payFromVault. Imports are NOT reversible. |

**Editable proposals (ADR-031):** a proposal may mark one or more fields as directly editable on the card instead of static text — today, `propose_add_transaction`'s category. The descriptor carries `editable: { field, label, selectedId, options }[]`; a synthetic `{ id: "__other__", label: "Otra…" }` option is always last. On Telegram, a `✏️ {label}` button reveals the option list (`eopen:`), tapping an option applies it and re-renders the card (`e:`) — this mutates only the *pending* proposal's draft, it does **not** approve. On web, the same descriptor renders as a `<select>` (Frontend pass), calling `POST /api/proposals/edit`. Both channels share one mutation, `applyProposalEdit()`. Approve/Dismiss are unchanged for every proposal without an editable field.

---

## 5. Domain rules: Vaults

A **vault** (a.k.a. pocket) is a standalone pot of earmarked money. It is **not** part of
the SavingsAccount / liquidity model — it has its own ledger and balance and does not
appear in the loans/liquidity KPIs. (See ADR-014, amended by ADR-021.)

**Sourced vs. notional contributions (ADR-021):** A vault entry may optionally name a
`sourceAccountId`. When it does, the contribution is **sourced** — the funds move out of
that savings account's computed `available` balance and into the vault. The account
balance drops; the vault balance rises. These sourced amounts are tracked in `inVaults`
(returned by `get_loans()`), a figure that is **separate from `totalSavings`**. The
conserved quantity is `netWorth = totalSavings + inVaults`. Without a `sourceAccountId`,
a contribution is **notional** — it earmarks money conceptually but does not touch any
savings account balance. Choose based on whether the user is actually moving real money.

**Kinds** (label that drives prioritization and tone, not behavior):
`MANDATORY` (must-fund — e.g. taxes, insurance) and `LEISURE` (wants — e.g. a trip).
Extend the enum as needed.

**Shapes:**

- **`FIXED_DEADLINE`** — has `targetAmount` and `targetDate`.
  - `remaining = max(0, targetAmount − balance)`
  - `monthsLeft = max(1, whole months from this month through targetDate)`
  - `requiredThisMonth = remaining / monthsLeft`
- **`OPEN_ENDED`** — no deadline, optional aspirational target. `requiredThisMonth = 0`;
  the agent may still *suggest* pacing but never reports a hard "behind".

**Shortfall = automatic re-spread (no money moves, no debt created).** Because
`requiredThisMonth` is always recomputed as `remaining / monthsLeft`, underfunding one
month organically raises next month's required amount. The agent's job on a shortfall is
to **warn and re-plan**, never to silently pull from savings or open an installment. (If
the user *explicitly* asks to raid savings to cover a vault, that's a normal withdrawal
on the source account plus a vault contribution — propose both as separate cards and say
so.)

**Status tiers** (for a given month, used by the agent and the banner):

| Status | Condition |
|---|---|
| `Met` | balance ≥ targetAmount |
| `On track` | contributedThisMonth ≥ requiredThisMonth |
| `Behind` | contributedThisMonth < requiredThisMonth, targetDate not past |
| `Overdue` | targetDate is past and balance < targetAmount |
| `—` (info only) | OPEN_ENDED |

**Suggestion banners feed deterministically from data, not from the agent.** The
"what you must save this month" banner is computed by `getVaultObligations()` and rendered
in the app. The agent *complements* it: from the banner the user can open the chat
pre-seeded with that vault's context and say "draft it," and the agent responds with a
`propose_vault_contribution` card. The banner is the alarm; the agent is the hands.

---

---

## 5b. Domain rules: Recurring Expenses + Sinking Funds

A **recurring expense** is a non-monthly cost the user knows is coming: taxes, oil change, car inspection, insurance. The key fields are `estimatedAmount`, `cadenceMonths`, and `nextDueDate`.

**Set-aside math:** `monthlySetAside = estimatedAmount / monthsUntilDue`. `monthsUntilDue` is always at least 1 — if the item is due this month, the full estimated amount is the set-aside. This is the re-spread principle: falling behind one month silently raises next month's requirement; no debt is created.

**Cycle roll:** On payment, `nextDueDate` advances by `cadenceMonths` via `rollCycle()`. The actual paid amount can differ from the estimate (user adjusts at pay time).

**Sinking-fund vault (goalType = RECURRING):** A vault that accumulates monthly set-asides for a basket of recurring expenses linked via `fundingVaultId`. Its `requiredThisMonth` is `max(0, sum(monthlySetAside(item)) − balance)` over all active linked expenses — same "remaining = target − balance" idea as `FIXED_DEADLINE`, applied to the pooled total, so an existing balance offsets the ask instead of being double-counted. The agent should:
- Use `get_recurring_expenses` to see upcoming bills and set-asides.
- Use `get_vault_obligations` to see if the sinking fund is on pace (`On track`) or `Underfunded`.
- When the user mentions a bill they pay periodically, propose `propose_create_recurring_expense`.
- When the user says they paid a recurring bill, read `get_recurring_expenses` first: with a funding vault propose `propose_pay_from_vault`, without one `propose_pay_recurring`.
- Quote the actual set-aside figure when answering "how much should I put in the Car fund this month?"

**Status tiers for recurring expenses:**
| Status | Condition |
|---|---|
| Funded | fundingVaultId set and vault balance ≥ estimatedAmount |
| DueSoon | nextDueDate falls within the current month |
| Overdue | nextDueDate is in the past |
| Underfunded | has a funding vault but vault balance < estimatedAmount, or no vault |

---

---

## 5c. Domain rules: Forecasting

The forecast is **historical-only** — it reads past import batches (last 6 months) and predicts where variable categories will land at month-end. It does **not** read current-month actuals (there are none until an import happens).

**Key rules:**

- **Ranges, not point certainties.** Each category produces a `{ expected, low, high, confidence }` band (±1 std dev). The agent should quote a range, not a single number, and say "projected" not "will be."
- **Quiet on thin data.** When `dataSufficiency === "thin"` (fewer than 3 months of history), the agent acknowledges the projection isn't reliable yet. It should NOT fabricate numbers or confidence.
- **Temper vault-funding advice when below target.** If `projectedSavingsRate` is below `savingsRateTarget` and `vsTarget < 0`, the agent should note the shortfall and suggest funding vaults lighter this month rather than pushing the user into further deficit.
- **Income fallback.** Phase B (`getIncomePlan`) is not yet shipped. `expectedIncome` is the trailing income average from `getTrends`. When income has been highly variable, the agent should acknowledge uncertainty on that dimension too.

---

---

## 5d. Domain rules: Conversational entry

Conversational entry covers the set of proposal tools that write to Installments and Loans. These tools interact with real money and structured records — follow these rules to keep proposals correct and honest.

**Read before you propose.** Always call `get_installments()` or `get_loans()` before any proposal in these domains. Name resolution (installment description → id, debtor name → id, card name → id) happens in the proposal tool itself, but you need the list to confirm names before calling.

**Name resolution order:**
1. Case-insensitive exact match first.
2. If no exact match, case-insensitive partial match (contains).
3. If still no match → `blockingMessage` is returned as an error; the tool loop surfaces it back to the model, which must ask the user to clarify.

**In-proposal entity creation rules:**
- `CreditCard` — may be auto-created in a `createInstallment` proposal if `cardName` doesn't exist. The proposal card labels it "⚠ new card will be created."
- `Debtor` — may be auto-created in a `createLoan` proposal if `debtorName` doesn't exist. Same label.
- `SavingsAccount` — NEVER auto-created. If `fundingAccountName` is not found, the tool returns a blocking message asking the user which account to use.

**True-cost preview for installments.** Every `propose_create_installment` card must show:
- Monthly capital (P/n)
- First cuota with interest (higher because early balance is larger)
- Total interest over the full term
- Total repaid (principal + interest)

This uses German amortization (`computeInstallmentDue` in `installment-utils.ts`; interest accrues by the days of the card billing period, ADR-071). Never omit the cost preview.

**Resulting balance for loan payments.** Every `propose_record_loan_payment` card must show the current outstanding and the balance after this payment. When a debtor has multiple active loans, note which one is being targeted (oldest by creation date) and how many remain.

**Undo scope.** `propose_undo_last` only searches proposals with `status = "approved"` and `action` in the reversible set. Imports are never reversible (re-import the correct file instead). Undo itself is a proposal — the user must approve it. After a successful undo, the original proposal's status is set to `"undone"`.

**Telegram undo button.** After approving a reversible action via Telegram, the webhook automatically sends an "↩ Undo" inline button. Tapping it triggers `propose_undo_last` targeting that specific proposal.

---

## 5e. Domain rules: Savings-account adjustments vs. vaults, ask-XOR-propose (ADR-027)

**A savings account is not a vault.** `propose_account_adjustment` and `propose_transfer` operate on `SavingsAccount` balances (the loans/liquidity model). `propose_vault_*` tools operate on a vault's own ledger (§5) — a separate concept with its own balance that is never part of `totalSavings`. Never treat a savings account id as a vault id or vice versa.

**Gift / direct expense ≠ loan.** Money leaving an account with no repayment expected (a gift, a direct purchase, a balance correction) is `propose_account_adjustment` with a negative amount. `propose_create_loan` is reserved for money expected back from a named debtor — the presence of a debtor is what makes it a loan, not the act of money leaving an account.

**Savings accounts are never auto-created.** Same rule as §5d for `fundingAccountName`: if `accountName` / `fromAccountName` / `toAccountName` doesn't resolve against `get_loans()`, the tool returns a `blockingMessage` listing the real accounts — never invent or silently create one.

**Ask XOR propose — one turn is never both.** If any required field is missing or the request is ambiguous, the agent asks exactly ONE concise clarifying question and emits no proposal tool call that turn. Only once every field is known does it emit exactly one proposal, with no accompanying question. This was previously violated (a turn could both ask and propose, confusing the user) and is now an explicit `prompt.ts` rule.

**History threading.** Telegram (`route.ts`) and web (`chat/route.ts`) both persist a combined assistant-turn record — `[text, proposalSummary].filter(Boolean).join("\n\n")` — instead of only `result.text`. A turn whose sole output is a proposal (no text) still lands in `ChatMessage`, so the next turn's history shows what was already proposed instead of the model re-asking or drifting to a different tool.

---

## 5f. Domain rules: Bot-captured transactions (ADR-030, ADR-031)

A **transaction** added via `propose_add_transaction` is an expense-analysis record — same shape as a MoneyLover import row, but with `source = MANUAL`, no `batchId`, and a direct `appCategoryId`. It is **not** a `SavingsAccount` operation: `wallet` is a free-text label (e.g. "Bancolombia" from a bank notification), never resolved against `get_loans()`, and never touches any account balance. Do not confuse this with `propose_account_adjustment` — that's for a real savings-account balance change; this is purely a categorized expense/income entry for the monthly analysis.

**Bank-message ingestion is self-contained and one-shot.** A bank/payment notification already carries everything needed: amount, date, merchant (→ `note`), and account (→ `wallet`). On such a message, call `get_categories`, pick a best-guess category, and emit exactly **one** `propose_add_transaction` card in the same turn — never ask a clarifying question about the category (it's editable on the card; see ADR-031). This is a scoped exception to ask-XOR-propose (§5e) for category on this tool specifically — every other field still follows that rule normally.

**Bot primary, MoneyLover backfills.** Live bot capture (Telegram + Shortcut ingest) is the primary expense-capture path. The weekly MoneyLover import is a backfill: on import, a MoneyLover row matching an existing MANUAL transaction (same calendar day + exact amount) is skipped as a duplicate, and the import result reports how many were skipped.

---

## 5g. Domain rules: Counterparty rules & auto-record (ADR-032, ADR-033)

**A transfer to a named account is a payment, not a self-transfer.** Colombian bank messages say "transferencia a la cuenta 617…" — that account is a destination the money is being paid TO (a person, a merchant, a purpose), never one of the user's own `SavingsAccount`s. Never propose `propose_transfer`/`propose_account_adjustment` for this; it's a `propose_add_transaction` like any other bank message.

**Extract the counterparty; matching is automatic.** When a bank message names a destination account, merchant, or sender, pass it to `propose_add_transaction` as `counterpartyAccount`/`counterpartyMerchant`/`counterpartySender` (plus `direction`), the same way you already extract amount/date/wallet/note. You do **not** need to call `get_counterparty_rules` yourself before proposing — the resolver consults the dictionary internally. MERCHANT/SENDER matching is loose (ADR-061): case, accents, spaces and symbols are ignored, and a rule of ≥ 4 characters also matches a longer name it is a prefix of ("UBERRIDES" catches "UBER RIDES*DL"); an exact key wins, then the longest prefix. A payment processor's name in front of the merchant ("DLO UBER*RIDES", "DL*UBER RIDES", "PAYPAL *NETFLIX") is dropped first (ADR-090). ACCOUNT stays an exact digits match. The rule's wallet shows as the linked Wallet's name (ADR-062).

**Category when there's no rule (ADR-061, ADR-090).** Single transactions: rule → tag default → **history** (the category most often given to past transactions whose note names the same counterparty, `lib/category-history.ts`) → your `appCategoryName` guess → first category alphabetically. The shortlist lists the history's categories first, then your guess. With no hashtag in the message, the card carries the counterparty's usual tags (on at least half of its past transactions). Batch rows keep the older order: rule → your guess → history → first category.

**A category named for a card already up (ADR-090).** When the user names a category for a pending transaction card (after "Other…", or correcting the guess), call `set_card_category`: the same card changes in place and logs `⟦event⟧ proposal_edited`. Never a second `propose_add_transaction` for the same purchase.

**Matched + autoRecord → recorded immediately, not a card.** If the counterparty matches a `CounterpartyRule` with `autoRecord: true` and the amount/date parsed with basic confidence, the transaction is created right away using the **rule's** `appCategoryId` and `wallet` — overriding whatever category you guessed and whatever account the message stated. The user is notified on Telegram (`✅ Registrado: …` with `[✏️ Editar] [↩︎ Deshacer]`) instead of seeing an approval card. Your tool_result confirms this happened; say so plainly ("recorded automatically per your rule for account 617…"), don't say "drafted for your approval" for this case.

**Unmatched, or matched-but-not-autoRecord → Phase 1 behavior, unchanged.** No rule, or a rule with `autoRecord: false`, or a low-confidence parse: falls through to the normal pre-filled editable card exactly as before (§5f). Nothing about the ordinary transaction flow changes when there's no confident match.

**Learning from corrections is a light nudge, not automatic.** After the user corrects or approves an unmatched transaction, they may see a follow-up suggestion offering to remember the mapping. The offer is checked again when it would be made (`execute-proposal.ts`): if a rule matches the counterparty by then (created since, or caught by the looser ADR-061 matching), no offer is shown, so it never proposes a duplicate. If they reply affirmatively, build a `propose_create_counterparty_rule` from what was parsed (destination account for transfers, merchant for card purchases, sender for inbound) and let them adjust it before approving — this is the organic path; the settings page is the manual one.

---

## 5h. Domain rules: Card-screenshot batch ingestion (ADR-034)

Builds on §2b's Telegram image-input channel (Part 1) and §5g's counterparty-rule dictionary.

**When to use this tool.** A credit-card statement/screenshot (a LIST of card purchases, e.g. a banking app's transaction history) is `propose_add_transactions_batch`, not `propose_add_transaction` — never call the single-transaction tool once per row. A single bank notification (one purchase) is still `propose_add_transaction`, unchanged. So is a screenshot of ONE payment (a transfer receipt from Nequi or Bancolombia, a store receipt): it is a bank notification in image form, with the date printed on it, the recipient as counterparty so rules named after people route it, the paying account as wallet (omitted → default spending wallet, no question), and a transfer to a person is a payment, never a loan, unless the user says so.

**Extraction is one-shot, no per-row questions.** Extract every visible row as `{ vendor, amount, date?, appCategoryName? }` (amount is always a positive magnitude — the tool negates it, since card purchases are always expenses) and mark rows that look crossed out / scratched as `scratched: true`, best-effort. Rows marked pending ("Pendiente", "En proceso") are always extracted with `pending: true`, never dropped; they stay included and show a "· pending" note on the card, and the user decides whether to add them. Emit exactly ONE `propose_add_transactions_batch` call with the full list, in the same turn the image arrives; never ask a clarifying question per row. The card is the confirmation: the model must not first show the rows as a table and ask "Shall I draft these?", and after the call it replies in one or two lines (count, card, total, any pre-excluded row) instead of repeating the rows the card already lists. Uncertain rows (refunds/credits back to the card) go in with `scratched: true`; cashback/reward figures are not rows. The prompt alone did not hold this (2026-12-10), so the image turn also runs with `forceInitialToolUse`, which sends `tool_choice: any` until the turn has a proposal or auto-record (at most 3 calls) — a read like `get_categories` first can't end in a prose question.

**Scratch-out detection is entirely the model's job.** The resolver only reads whatever `scratched` boolean the model sent (`included = !scratched`) — there is no server-side image re-analysis. If the model gets a scratch-out wrong, the user corrects it on the card (toggle button), not by re-sending the image.

**Category resolution per item:** a `CounterpartyRule` match by vendor (direction always EXPENSE — card purchases are never income) supplies the category; otherwise the model's `appCategoryName` guess, then the counterparty's history, then the first category alphabetically (ADR-061). This is a DELIBERATE, narrower reuse than §5g's auto-record path — **a rule match here NEVER auto-records.** Every batch, matched or not, still goes through the review card; only the rule's `appCategoryId` is borrowed, never its `wallet`.

**Wallet = batch-level `walletId`, never the card's name or the rule's wallet (ADR-088).** Every included row is paid from the batch's wallet: the default spending one, unless the user names another (`walletName`) or changes "Paid from" on the card. `cardLabel` is only the card's name, kept as the rows' wallet text. Unlike §5g's auto-record, a rule's own wallet isn't used: the whole statement is paid from one place.

**Per-item and batch-level editing (fully DB-resolvable, ADR-031's design principle applied to a list):** every item is independently toggle-able (include/exclude) and category-editable; the paying wallet is editable at the batch level. On Telegram, `bt:{idx}` toggles, `be:{idx}` opens a category picker for that row, `bs:{idx}:{optIdx}` applies a category, `bo` opens the wallet picker, `bc:{optIdx}` applies a wallet — every one of these mutates `PendingProposal.params.batch` and re-renders the card without approving, answerable from a plain DB read (no agent re-run). On web, the same three mutations are exposed via `POST /api/proposals/batch-edit`.

**Approve creates only the currently-included rows.** Because toggles/edits mutate `params.batch` after the card was first shown, `execute()` reads the CURRENT batch state at approve time, not the original tool-call input. The reply reports the count and total of what was actually created, plus a reminder to move that total to the (un-modeled) Bancolombia pocket — purely informational text, no pocket entity exists. On Telegram, this summary becomes the **persistent edited-message text** (not just the ephemeral approve-toast) — see ADR-034's "Surfacing that message on Telegram" note.

**Fully reversible.** `propose_undo_last` (or "deshacer") removes every transaction the batch created, exactly like a single `propose_add_transaction` undo.

---

## 6. Extensibility model

To add a capability later, in order:

1. **Read first.** If the agent needs new data, add a read tool that maps to a query
   function. Read tools are always safe to add.
2. **Proposal, never direct write.** A new mutating capability is a `propose_*` tool that
   returns an action card and maps, on approval, to an existing validated server action.
   If no server action exists yet, build it first (it must do its own validation).
3. **Register in three places:** the tool's JSON schema + executor in the route, the
   action-card renderer + approve handler in the chat UI, and this catalog (§4).
4. **Document domain rules** for the new area as a new §5-style section, and add an ADR if
   it touches a module boundary or an invariant (like derived balances).

Natural next expansions (not in v1): `propose_create_installment`, `propose_loan_payment`,
`propose_mark_installment_paid`, `propose_account_transfer`. Each is higher-stakes than a
vault entry — keep them behind the same propose-then-confirm gate.

---

## 7. Model & runtime

- **Model:** `claude-sonnet-4-6` (upgrade from Haiku — Sonnet is materially better at
  deciding when/what to call). Cost delta is negligible at personal volume.
- **System prompt:** minimal — role + current date + currency + current module context +
  a short statement of the propose-then-confirm contract. No baked-in snapshot.
- **Loop:** standard Anthropic tool-use cycle. The model emits `tool_use`; the route
  executes the tool (read tools hit the DB, proposal tools emit an action-card event and
  return "proposal surfaced, awaiting user approval"); the route feeds `tool_result` back
  and continues until `end_turn`.
- **History:** persisted in `ChatMessage`, capped at the 20 most recent messages across all
  channels (`desc + take: 20`, reversed to chronological order — ADR-029). A time-bounded
  window and a manual "reset topic" keyword are still open backlog items.

---

## 8. Response style checklist

- Lead with the answer, then the reasoning.
- Quote real figures from tools; never estimate when a tool can tell you.
- One proposal per card; explain why before the card.
- Say "drafted for your approval," never "done."
- Match the user's language. COP with separators. No filler disclaimers.
