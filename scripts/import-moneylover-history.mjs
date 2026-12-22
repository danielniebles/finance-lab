// One-off: load the full MoneyLover history (Debit Card and Savings exports,
// 2022 to July 2026) without moving any balance. See ADR-091.
//
// Usage (Node 23.6+, run `nvm use node` first; it imports the app's own .ts):
//   node scripts/import-moneylover-history.mjs            preview, writes no data
//   node scripts/import-moneylover-history.mjs --apply    back up, then write
//   --prod   use production (.env) instead of the local database (.env.local)
//
// Reads debit.csv and savings.csv from .scratch/moneylover/ (git-ignored), and
// writes savings-review.csv there: every Savings row with the category it gets
// and whether it is imported. Edit `category` or `import` (yes/no) and run
// again: the file wins over the rules. Delete it to start from the rules.
//
// Safe to run again: rows already imported are skipped (never updated, so
// review the file before --apply). To undo:
//   DELETE FROM "Transaction" WHERE id LIKE 'mlh\_%';
//   DELETE FROM "ImportBatch" WHERE id LIKE 'mlh\_%';
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { parse } from "dotenv";
import { PrismaClient } from "../src/generated/prisma/client.js";
import { financialMonthYear } from "../src/lib/financial-period-utils.ts";
import { computeWalletBalancesForAccount, groupByWalletId } from "../src/lib/wallet-balance-utils.ts";
import { ID_PREFIX, NEW_MAPPINGS, classify, parseCsv, parseExport, splitRecorded, toCsv, twinInDebit } from "./moneylover-history-rules.mjs";

const ROOT = path.resolve(import.meta.dirname, "..");
const DATA = path.join(ROOT, ".scratch", "moneylover");
const REVIEW = path.join(DATA, "savings-review.csv");
const REVIEW_COLUMNS = ["id", "date", "amount", "note", "category", "import", "why"];
const LOCAL_CONTAINER = "finance-lab-db-1";
const WALLETS = { "Debit Card": "debit/daily", Savings: "savings" };
const CHUNK = 500;
const LOAN_DAYS = 20;

const iso = (date) => date.toISOString().slice(0, 10);
const cop = (n) => Math.round(n).toLocaleString("es-CO");
const total = (rows) => cop(rows.reduce((s, r) => s + r.amount, 0));
const oneLine = (r) => `${iso(r.date)}  ${cop(r.amount).padStart(12)}  ${r.note.replace(/\s+/g, " ").slice(0, 50)}`;

function readArgs() {
  const args = process.argv.slice(2);
  const unknown = args.filter((a) => !["--apply", "--prod"].includes(a));
  if (unknown.length > 0) throw new Error(`Unknown option: ${unknown.join(" ")}`);
  return { apply: args.includes("--apply"), prod: args.includes("--prod") };
}

function target(prod) {
  const env = parse(readFileSync(path.join(ROOT, prod ? ".env" : ".env.local")));
  const url = new URL(env.DIRECT_URL);
  const ok = prod ? url.hostname.endsWith(".supabase.com") : ["localhost", "127.0.0.1"].includes(url.hostname);
  if (!ok) throw new Error(`Refusing: unexpected host ${url.hostname}`);
  const startDay = Number(env.FINANCIAL_MONTH_START_DAY);
  if (!Number.isInteger(startDay)) throw new Error("FINANCIAL_MONTH_START_DAY is missing.");
  return { url, startDay };
}

function backUp(url, prod) {
  const flags = "--schema=public --no-owner --no-privileges --no-comments";
  // The URL goes by env, never on the command line.
  const args = prod
    ? ["run", "--rm", "-e", "PGURL", "postgres:17-alpine", "sh", "-c", `pg_dump "$PGURL" ${flags}`]
    : ["exec", LOCAL_CONTAINER, "pg_dump", "-U", url.username, url.pathname.slice(1)];
  const dump = execFileSync("docker", args, {
    env: { ...process.env, PGURL: url.href },
    maxBuffer: 1024 ** 3,
    stdio: ["ignore", "pipe", "inherit"],
  });
  if (!dump.includes("_prisma_migrations")) throw new Error("The backup looks wrong. Nothing was changed.");
  const stamp = new Date().toISOString().slice(0, 19).replace("T", "_").replaceAll(":", "");
  const file = path.join(ROOT, "backups", `${prod ? "prod" : "local"}-pre-moneylover-history-${stamp}.sql`);
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, dump);
  console.log(`\nBackup: ${path.relative(ROOT, file)}`);
}

function readExport(file, wallet) {
  const full = path.join(DATA, file);
  if (!existsSync(full)) throw new Error(`Missing ${path.relative(ROOT, full)}: export the "${wallet}" sheet as CSV.`);
  return parseExport(readFileSync(full, "utf8"), wallet);
}

async function loadState(db) {
  const [wallets, stored, categories, mlCategories, batches, loans] = await Promise.all([
    db.wallet.findMany({ where: { name: { in: Object.values(WALLETS) }, account: { name: "Bancolombia" } } }),
    db.transaction.findMany({ select: { id: true, date: true, amount: true, walletId: true } }),
    db.appCategory.findMany({ select: { id: true, name: true } }),
    db.moneyLoverCategory.findMany({ include: { mapping: true } }),
    db.importBatch.findMany({ select: { id: true, month: true, year: true } }),
    db.loan.findMany({ select: { date: true, amount: true, payments: { select: { date: true, amount: true } } } }),
  ]);
  return { wallets, stored, categories, mlCategories, batches, loans };
}

/** The user's edits in savings-review.csv, by row id. */
function readReview(state) {
  if (!existsSync(REVIEW)) return new Map();
  const names = new Set(state.categories.map((c) => c.name));
  const rows = parseCsv(readFileSync(REVIEW, "utf8"));
  for (const r of rows) {
    if (!names.has(r.category)) throw new Error(`${path.basename(REVIEW)}: no category "${r.category}" (${r.date} ${r.note}).`);
    if (!["yes", "no"].includes(r.import)) throw new Error(`${path.basename(REVIEW)}: import must be yes or no (${r.date} ${r.note}).`);
  }
  return new Map(rows.map((r) => [r.id, r]));
}

function planSavings(rows, debit, review) {
  return rows.map((row) => {
    const rule = classify(row);
    const twin = rule.kind === "normal" || rule.kind === "unsorted" ? twinInDebit(row, debit) : null;
    const notes = [];
    if (twin) notes.push(`similar in Debit: ${oneLine(twin)}`);
    if (rule.kind === "unsorted") notes.push("no rule matched");
    const edit = review.get(row.id);
    return { ...row, ...rule, category: edit?.category ?? rule.category, skip: edit?.import === "no", why: notes.join("; "), twin };
  });
}

function buildPlan(state, startDay) {
  const debitAll = readExport("debit.csv", "Debit Card");
  const savingsAll = readExport("savings.csv", "Savings");
  const done = new Set(state.stored.filter((t) => t.id.startsWith(ID_PREFIX)).map((t) => t.id));
  const walletOf = Object.fromEntries(
    Object.entries(WALLETS).map(([label, name]) => {
      const found = state.wallets.filter((w) => w.name === name);
      if (found.length !== 1) throw new Error(`Expected one Bancolombia wallet named "${name}", found ${found.length}.`);
      return [label, found[0]];
    }),
  );
  const split = (rows, label) =>
    splitRecorded(rows, state.stored.filter((t) => !done.has(t.id) && t.walletId === walletOf[label].id));

  const debit = split(debitAll, "Debit Card");
  const savings = split(savingsAll, "Savings");
  const debitPlan = debit.fresh.map((r) => ({ ...r, ...classify(r), skip: false }));
  const savingsPlan = planSavings(savings.fresh, debitAll, readReview(state));
  const chosen = [...debitPlan, ...savingsPlan].filter((r) => !r.skip);

  for (const r of chosen) {
    if (r.date >= walletOf[r.wallet].openingDate) throw new Error(`Refusing: would move the ${r.wallet} balance: ${oneLine(r)}`);
  }
  const rows = chosen.filter((r) => !done.has(r.id)).map((r) => ({ ...r, ...financialMonthYear(r.date, startDay), walletId: walletOf[r.wallet].id }));
  return { debit, savings, savingsPlan, rows, alreadyImported: chosen.length - rows.length };
}

/** Loan rows with no Loan or repayment of a similar amount near that date. */
function loansNotInApp(rows, loans) {
  const near = (a, b) => Math.abs(a.date - b.date) <= LOAN_DAYS * 86_400_000 && Math.abs(Math.abs(a.amount) - b.amount) <= 0.02 * b.amount;
  const repayments = loans.flatMap((l) => l.payments);
  return rows.filter((r) => r.kind === "loan" && !(r.amount < 0 ? loans : repayments).some((l) => near(r, l)));
}

function section(title, rows, extra = () => "") {
  console.log(`\n${title}: ${rows.length}`);
  for (const r of rows) console.log(`  ${oneLine(r)}${extra(r)}`);
}

function report(plan, state) {
  const { debit, savings, savingsPlan, rows } = plan;
  const months = new Set(rows.map((r) => `${r.year}-${r.month}`));
  const known = new Set(state.batches.map((b) => `${b.year}-${b.month}`));
  const moves = rows.filter((r) => r.kind === "transfer");
  const loans = rows.filter((r) => r.kind === "loan");
  const real = rows.filter((r) => !["transfer", "loan"].includes(r.kind));
  console.log(`To import: ${rows.length} (Debit ${rows.filter((r) => r.wallet === "Debit Card").length}, Savings ${rows.filter((r) => r.wallet === "Savings").length})`);
  console.log(`  Income ${total(real.filter((r) => r.amount > 0))} | spending ${total(real.filter((r) => r.amount < 0))}`);
  console.log(`  Transfers ${moves.length} | loans ${loans.length} (neither counts as income or spending)`);
  console.log(`  New months ${[...months].filter((m) => !known.has(m)).length} | months that already exist ${[...months].filter((m) => known.has(m)).length}`);
  console.log(`Already in the app: Debit ${debit.recorded}, Savings ${savings.recorded}. From an earlier run: ${plan.alreadyImported}`);
  section("Skipped, recorded a day apart", [...debit.shifted, ...savings.shifted]);
  section("Similar in both wallets (usually a payment split in two; set import to no if it is a repeat)", savingsPlan.filter((r) => r.twin), (r) => `  [${r.skip ? "skipped" : "imported"}] ${r.why}`);
  section("Loans with no record in the app (imported as moves; the app keeps its own loans)", loansNotInApp(rows, state.loans), (r) => `  (${r.wallet})`);
  section("Savings with no rule (go to Withdrawal unless edited)", rows.filter((r) => r.kind === "unsorted" && r.category === "Withdrawal"));
}

function writeReview(savingsPlan) {
  if (existsSync(REVIEW)) return console.log(`\nUsing ${path.relative(ROOT, REVIEW)}`);
  const rows = savingsPlan.map((r) => ({ ...r, date: iso(r.date), import: r.skip ? "no" : "yes" }));
  writeFileSync(REVIEW, toCsv(REVIEW_COLUMNS, rows));
  console.log(`\nWrote ${path.relative(ROOT, REVIEW)}: edit it to change a category or skip a row.`);
}

/** Every wallet's balance, from the app's own rule. */
async function balances(db) {
  const [accounts, transactions] = await Promise.all([
    db.savingsAccount.findMany({
      include: { wallets: true, entries: true, loansGiven: { include: { payments: true } }, transfersFrom: true, transfersTo: true, vaultEntriesFunded: true },
    }),
    db.transaction.findMany({ where: { walletId: { not: null } }, select: { walletId: true, date: true, amount: true } }),
  ]);
  const byWallet = groupByWalletId(transactions);
  return new Map(accounts.flatMap((a) => computeWalletBalancesForAccount(a, byWallet).map((w) => [`${a.name} / ${w.name}`, w.balance])));
}

/** MoneyLover categories by name, creating the unknown ones with their mapping. */
async function ensureMlCategories(tx, rows, state, appId) {
  const byName = new Map(state.mlCategories.map((c) => [c.name, c]));
  for (const name of new Set(rows.map((r) => r.mlCategory))) {
    const known = byName.get(name);
    if (known?.mapping) continue;
    const to = NEW_MAPPINGS[name];
    // Salary has never been mapped: its rows get Income below.
    if (!known && !to) throw new Error(`No mapping for the MoneyLover category "${name}".`);
    const row = known ?? (await tx.moneyLoverCategory.create({ data: { name } }));
    if (to) await tx.categoryMapping.create({ data: { moneyLoverCategoryId: row.id, appCategoryId: appId(to) } });
    byName.set(name, row);
  }
  return byName;
}

async function ensureBatches(tx, rows, state) {
  const ids = new Map(state.batches.map((b) => [`${b.year}-${b.month}`, b.id]));
  const byMonth = Map.groupBy(rows, (r) => `${r.year}-${r.month}`);
  for (const [key, list] of byMonth) {
    if (ids.has(key)) continue;
    const times = list.map((r) => r.date.getTime());
    const batch = await tx.importBatch.create({
      data: {
        id: `${ID_PREFIX}batch_${key}`,
        filename: "MoneyLover history (Debit Card, Savings)",
        month: list[0].month,
        year: list[0].year,
        periodStart: new Date(Math.min(...times)),
        periodEnd: new Date(Math.max(...times)),
      },
    });
    ids.set(key, batch.id);
  }
  return ids;
}

/** All or nothing: any balance that moves rolls everything back. */
async function write(db, rows, state) {
  const appIds = new Map(state.categories.map((c) => [c.name, c.id]));
  const appId = (name) => {
    if (!appIds.has(name)) throw new Error(`The app has no category "${name}".`);
    return appIds.get(name);
  };
  return db.$transaction(
    async (tx) => {
      const before = await balances(tx);
      const mlCategories = await ensureMlCategories(tx, rows, state, appId);
      const batchIds = await ensureBatches(tx, rows, state);
      const data = rows.map((r) => {
        const category = r.category ?? (r.mlCategory === "Salary" ? "Income" : null);
        return {
          id: r.id,
          externalId: r.externalId,
          date: r.date,
          amount: r.amount,
          wallet: r.wallet,
          walletId: r.walletId,
          note: r.note || null,
          batchId: batchIds.get(`${r.year}-${r.month}`),
          moneyLoverCategoryId: mlCategories.get(r.mlCategory).id,
          appCategoryId: category && appId(category),
          source: "MONEYLOVER",
          // By category, so an edit in the review file is honoured too.
          isTransfer: ["Loans", "Incoming Transfer", "Outgoing Transfer"].includes(category),
        };
      });
      for (let i = 0; i < data.length; i += CHUNK) await tx.transaction.createMany({ data: data.slice(i, i + CHUNK) });
      const after = await balances(tx);
      const moved = [...after].filter(([name, value]) => value !== before.get(name));
      if (moved.length > 0 || after.size !== before.size) {
        throw new Error(`Rolled back: these balances would change: ${moved.map(([n]) => n).join(", ")}`);
      }
      return after;
    },
    { timeout: 60_000, isolationLevel: "RepeatableRead" },
  );
}

async function main() {
  const { apply, prod } = readArgs();
  const { url, startDay } = target(prod);
  console.log(`Target: ${prod ? `PRODUCTION (${url.hostname})` : "local database"}\n`);
  const db = new PrismaClient({ datasourceUrl: url.href });
  try {
    const state = await loadState(db);
    const plan = buildPlan(state, startDay);
    report(plan, state);
    writeReview(plan.savingsPlan);
    if (!apply) return console.log("\nPreview only, no data was written. Run again with --apply.");
    if (plan.rows.length === 0) return console.log("\nNothing left to import.");
    backUp(url, prod);
    const after = await write(db, plan.rows, state);
    console.log(`\nImported ${plan.rows.length} rows. Balances, unchanged:`);
    for (const [name, value] of after) console.log(`  ${name}: ${cop(value)}`);
  } finally {
    await db.$disconnect();
  }
}

main().catch((e) => {
  console.error(e.message);
  process.exitCode = 1;
});
