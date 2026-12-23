// Resolver for propose_pay_from_vault (ADR-085): matches the vault, the
// purchases and the wallet by name, works out the top-up and who ends
// underfunded, and blocks with a question when something is ambiguous.

import { db } from "@/lib/db";
import { formatCOP } from "@/lib/format";
import { appTodayISO } from "@/lib/financial-period-utils";
import { parseISODate } from "@/lib/form-format";
import { rollCycle } from "@/lib/recurring-utils";
import { loadVaultEnvelopes } from "@/lib/queries/vault-envelopes";
import { planVaultPayment, type VaultPaymentPlan } from "@/lib/vault-allocation";
import type { VaultPaymentInput } from "@/lib/actions/vault-payments";
import { blockingProposal, buildResolvedProposal, type ProposalField, type ResolvedProposal } from "./shared";

export type VaultPaymentParams = {
  vaultId: string;
  vaultName: string;
  payments: VaultPaymentInput[];
  date: string;
  walletId: string | null;
  topUp: number;
};

type Named = { id: string; name: string };
type RawItem = { name?: string; amount?: number; recurringExpenseId?: string };
type VaultState = Awaited<ReturnType<typeof loadVaultEnvelopes>>;

/** Something the user has to settle; its message goes back to the model. */
export class NeedsAnswer extends Error {}

const normalize = (s: string) =>
  s.normalize("NFD").replace(/\p{Diacritic}/gu, "").trim().toLowerCase();

/** What the text could mean: an id, else an exact name, else names that contain it or are part of it. */
function matchesFor<T extends Named>(text: string, options: T[]): T[] {
  const byId = options.filter((o) => o.id === text);
  if (byId.length > 0) return byId;
  const wanted = normalize(text);
  if (!wanted) return [];
  const exact = options.filter((o) => normalize(o.name) === wanted);
  if (exact.length > 0) return exact;
  return options.filter((o) => {
    const name = normalize(o.name);
    return name.includes(wanted) || wanted.includes(name);
  });
}

const names = (options: Named[]) => options.map((o) => o.name).join(", ");

export async function resolveVault(text: string): Promise<Named> {
  const vaults = await db.vault.findMany({ where: { archivedAt: null }, select: { id: true, name: true } });
  const found = matchesFor(text, vaults);
  if (found.length === 1) return found[0];
  throw new NeedsAnswer(`Which vault is "${text}"? Ask the user. Options: ${names(found.length > 0 ? found : vaults)}.`);
}

function resolveExpenseId(raw: RawItem, label: string, items: VaultState["items"]): string | null {
  if (raw.recurringExpenseId) {
    const known = items.some((i) => i.id === raw.recurringExpenseId);
    if (!known) throw new NeedsAnswer(`${label}: that recurring expense isn't funded by this vault. Check get_recurring_expenses.`);
    return raw.recurringExpenseId;
  }
  const found = matchesFor(label, items);
  if (found.length > 1) throw new NeedsAnswer(`"${label}" could be ${names(found)}. Ask the user which one.`);
  return found[0]?.id ?? null;
}

/** The purchases as payments; two on the same recurring expense become one. */
function resolvePayments(rawItems: RawItem[], state: VaultState): VaultPaymentInput[] {
  if (rawItems.length === 0) throw new NeedsAnswer("No purchases given. Ask the user what was paid and how much.");
  const payments: VaultPaymentInput[] = [];
  for (const raw of rawItems) {
    const label = raw.name?.trim() || "Purchase";
    const amount = Number(raw.amount);
    if (!(amount > 0)) throw new NeedsAnswer(`How much was ${label}? Ask the user for a positive amount.`);
    const expenseId = resolveExpenseId(raw, label, state.items);
    const same = payments.find((p) => expenseId !== null && p.expenseId === expenseId);
    if (same) {
      same.amount += amount;
      same.label += ` + ${label}`;
      continue;
    }
    const expense = state.items.find((i) => i.id === expenseId);
    payments.push({ expenseId, label, amount, categoryId: expense?.appCategoryId ?? state.vault.fundingCategoryId });
  }
  return payments;
}

/** The wallet paying the top-up. */
function resolveTopUpWallet(text: string | undefined, topUp: number, vaultName: string): Promise<Named> {
  return resolveWallet(
    text,
    `${vaultName} is ${formatCOP(topUp)} short. If the user already said which wallet pays the top-up, call again with its exact name; otherwise ask which one.`,
  );
}

/**
 * The wallet the user named, or `ask` with the options. No fallback, not even an account's default
 * wallet when it has several: a guessed wallet would be charged.
 */
export async function resolveWallet(text: string | undefined, ask: string): Promise<Named> {
  const accounts = await db.savingsAccount.findMany({
    select: { name: true, wallets: { select: { id: true, name: true } } },
  });
  const wallets = accounts.flatMap((a) => a.wallets.map((w) => ({ ...w, account: a.name, full: `${a.name} ${w.name}` })));
  const list = (options: typeof wallets) => `Options: ${options.map((w) => w.full).join(", ")}.`;
  if (!text) throw new NeedsAnswer(`${ask} ${list(wallets)}`);

  const wanted = normalize(text);
  const full = wallets.find((w) => w.id === text || normalize(w.full) === wanted);
  if (full) return full;
  const exact = wallets.filter((w) => normalize(w.name) === wanted);
  const found = exact.length > 0 ? exact : wallets.filter((w) => normalize(w.account) === wanted);
  if (found.length === 1) return found[0];
  if (found.length > 1) throw new NeedsAnswer(`${ask} "${text}" could be several. ${list(found)}`);
  throw new NeedsAnswer(`${ask} None is called "${text}". ${list(wallets)}`);
}

/** Fills in the category of the payments that get part of the top-up. */
async function withCategories(
  payments: VaultPaymentInput[],
  plan: VaultPaymentPlan,
  categoryName: string | undefined,
): Promise<VaultPaymentInput[]> {
  const missing = payments.filter((p, k) => plan.topUpShares[k] > 0 && !p.categoryId);
  if (missing.length === 0) return payments;
  const category = categoryName
    ? await db.appCategory.findFirst({
        where: { isTransfer: false, name: { equals: categoryName.trim(), mode: "insensitive" } },
        select: { id: true },
      })
    : null;
  if (!category) {
    const labels = missing.map((p) => p.label).join(", ");
    throw new NeedsAnswer(`No category is linked to ${labels} or the vault. Call get_categories and pass appCategoryName, asking the user if unsure.`);
  }
  return payments.map((p) => ({ ...p, categoryId: p.categoryId ?? category.id }));
}

const day = (date: Date) =>
  date.toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });

async function nextCycleLines(payments: VaultPaymentInput[], plan: VaultPaymentPlan): Promise<string[]> {
  const ids = payments.map((p) => p.expenseId).filter((id): id is string => id !== null);
  if (ids.length === 0) return [];
  const rows = await db.recurringExpense.findMany({
    where: { id: { in: ids } },
    select: { id: true, name: true, estimatedAmount: true, nextDueDate: true, cadenceMonths: true },
  });
  return rows.map((r) => {
    const due = day(rollCycle(r.nextDueDate, r.cadenceMonths));
    return `${r.name} (${due}): ${formatCOP(plan.leftFor.get(r.id) ?? 0)} of ${formatCOP(r.estimatedAmount)} saved`;
  });
}

function paymentLine(p: VaultPaymentInput): string {
  return `${p.label}: ${formatCOP(p.amount)}${p.expenseId ? "" : " (not a recurring expense, withdrawal only)"}`;
}

function buildFields(
  payments: VaultPaymentInput[],
  plan: VaultPaymentPlan,
  extra: { date: string; balance: number; wallet: Named | null; nextCycle: string[] },
): ProposalField[] {
  const topUp = extra.wallet ? `${formatCOP(plan.topUp)} from ${extra.wallet.name}` : "Not needed";
  const fields: ProposalField[] = [
    { label: "Payments", value: payments.map(paymentLine).join("\n") },
    { label: "Date", value: extra.date },
    { label: "In the vault", value: formatCOP(extra.balance) },
    { label: "Top-up", value: topUp },
    { label: "Left in the vault", value: formatCOP(plan.endBalance) },
  ];
  if (plan.shortfalls.length > 0) {
    const lines = plan.shortfalls.map((s) => `${s.name} (${day(s.dueDate)}): loses ${formatCOP(s.lost)}`);
    // The leading ⚠ is what the card colours as a warning.
    fields.push({ label: "Underfunded", value: `⚠ ${lines.join("\n")}` });
  }
  if (extra.nextCycle.length > 0) fields.push({ label: "Next cycle", value: extra.nextCycle.join("\n") });
  return fields;
}

async function draftPayment(input: Record<string, unknown>): Promise<ResolvedProposal> {
  const date = (input.date as string | undefined) ?? appTodayISO();
  if (!parseISODate(date)) throw new NeedsAnswer(`"${date}" isn't a YYYY-MM-DD date.`);

  const vault = await resolveVault(String(input.vault ?? ""));
  const state = await loadVaultEnvelopes(db, vault.id);
  const matched = resolvePayments((input.items as RawItem[] | undefined) ?? [], state);
  const plan = planVaultPayment(state.balance, state.items, matched);
  const wallet =
    plan.topUp > 0 ? await resolveTopUpWallet(input.wallet as string | undefined, plan.topUp, vault.name) : null;
  const payments = await withCategories(matched, plan, input.appCategoryName as string | undefined);

  const params: VaultPaymentParams = {
    vaultId: vault.id,
    vaultName: vault.name,
    payments,
    date,
    walletId: wallet?.id ?? null,
    topUp: plan.topUp,
  };
  const nextCycle = await nextCycleLines(payments, plan);
  const fields = buildFields(payments, plan, { date, balance: state.balance, wallet, nextCycle });
  return {
    ...buildResolvedProposal(params, `Pay ${formatCOP(plan.total)} from ${vault.name}`, fields),
    modelNote: fields.map((f) => `${f.label}: ${f.value}`).join("\n"),
  };
}

export async function resolvePayFromVault(input: Record<string, unknown>): Promise<ResolvedProposal> {
  try {
    return await draftPayment(input);
  } catch (err) {
    if (err instanceof NeedsAnswer) return blockingProposal("Pay from vault", err.message, input);
    throw err;
  }
}
