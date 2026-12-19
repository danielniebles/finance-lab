// One-off: bring production up to the spending blocks work (ADR-082…084).
//   1. Pending Prisma migrations.
//   2. The category blocks chosen by hand (the migration only backfills
//      Fixed / Flexible).
//   3. The #fish and #suplements tags on the purchases tagged locally. Only the
//      tag link is added: date, amount, note and category are never touched.
//   4. The two "Arriendo Maria" installments: María as debtor, paid from her
//      Bancolombia account. Skipped if one already has another debtor.
//   5. The periodic purchases dismissed locally.
//
// Usage (Node 20.11+, run `nvm use node` first):
//   node scripts/prod-spending-blocks.mjs            preview, writes nothing
//   node scripts/prod-spending-blocks.mjs --apply    back up, then write
//   --local-db=<name>   use that database in the local Docker instead of prod
//
// Safe to run again: what is already in place is skipped. Don't re-run it after
// moving one of these categories to another block or undoing a dismissal: it
// would put them back.
import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { parse } from "dotenv";
import { PrismaClient } from "../src/generated/prisma/client.js";

const ROOT = path.resolve(import.meta.dirname, "..");

const BLOCKS = {
  ESSENTIAL: ["Supermarket", "Pets", "Services", "Gas", "Pharmacy", "Car"],
  FLEXIBLE: ["Personal Care", "Gifts & Donations", "Gaming", "Home Improvement"],
};

// Transaction ids are the same in both databases: local is a copy of prod.
const TAGS = [
  {
    name: "fish",
    category: "Supermarket",
    transactions: ["cmoamv5cu002cjs049mjdob8n", "cmskmm1300001la04kf6d1ruz", "cmwmmfwth0009l908b88ny3h3"],
  },
  {
    name: "suplements",
    category: "Health & Fitness",
    transactions: [
      "cmplav2530016js04bn7ftfz4",
      "cmtxihrus0001i304pjxrwtw2",
      "cmw0pqdcp0001ld080mlbwd6i",
      "cmw0pqv9i0003ld08mf0yxvn2",
    ],
  },
];

const DEBTOR = {
  id: "debtor_maria",
  accountId: "acc_bancolombia",
  installments: ["cmoeraf3d0006ju04bcgas4wg", "cmoerbvr90002lb0429dfgoyl"],
};

// PeriodicPurchaseDismissal keys: category id + normalized purchase name.
const DISMISSED = ["cmplaw5m60000l2042zo45vs0:huevos", "cat_pets:mercado pago laika", "cat_pets:simona"];

function readArgs() {
  const args = process.argv.slice(2);
  const localDb = args.find((a) => a.startsWith("--local-db="))?.split("=")[1];
  const unknown = args.filter((a) => a !== "--apply" && !/^--local-db=\w+$/.test(a));
  if (unknown.length > 0) throw new Error(`Unknown option: ${unknown.join(" ")}`);
  return { apply: args.includes("--apply"), localDb };
}

function envFile(name) {
  return parse(readFileSync(path.join(ROOT, name)));
}

/** Production from .env, or a named local database; anything else is refused. */
function targetUrl(localDb) {
  const url = new URL(localDb ? envFile(".env.local").DIRECT_URL : envFile(".env").DIRECT_URL);
  if (localDb) url.pathname = `/${localDb}`;
  const ok = localDb ? ["localhost", "127.0.0.1"].includes(url.hostname) : url.hostname.endsWith(".supabase.com");
  if (!ok) throw new Error(`Refusing: unexpected host ${url.hostname}`);
  return url;
}

function prisma(url, ...args) {
  const cli = path.join(ROOT, "node_modules/prisma/build/index.js");
  const config = path.join(ROOT, "scripts/prisma-target.config.mjs");
  execFileSync(process.execPath, [cli, ...args, "--config", config], {
    cwd: ROOT,
    stdio: "inherit",
    env: { ...process.env, TARGET_DATABASE_URL: url.href },
  });
}

/** Same dump as db-pull-prod.sh. The URL goes by env, never on the command line. */
function backUp(url) {
  const stamp = new Date().toISOString().slice(0, 19).replace("T", "_").replaceAll(":", "");
  const file = path.join(ROOT, "backups", `prod-pre-spending-blocks-${stamp}.sql`);
  const dumpCommand = 'pg_dump "$PGURL" --schema=public --no-owner --no-privileges --no-comments';
  const dump = execFileSync("docker", ["run", "--rm", "-e", "PGURL", "postgres:17-alpine", "sh", "-c", dumpCommand], {
    env: { ...process.env, PGURL: url.href },
    maxBuffer: 1024 ** 3,
    stdio: ["ignore", "pipe", "inherit"],
  });
  if (!dump.includes("_prisma_migrations")) throw new Error("The backup looks wrong. Nothing was changed.");
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, dump);
  console.log(`Backup: ${path.relative(ROOT, file)}`);
}

// Read through to_jsonb: before the migration "block" doesn't exist.
async function categoryChanges(db) {
  const rows = await db.$queryRaw`SELECT id, name, to_jsonb(c)->>'block' AS block FROM "AppCategory" c`;
  return Object.entries(BLOCKS).flatMap(([block, names]) =>
    names.map((name) => {
      const row = rows.find((r) => r.name === name);
      return { name, block, id: row?.id, from: row?.block ?? null, todo: !!row && row.block !== block };
    }),
  );
}

async function tagChanges(db) {
  const ids = TAGS.flatMap((t) => t.transactions);
  const rows = await db.transaction.findMany({
    where: { id: { in: ids } },
    select: { id: true, date: true, amount: true, note: true, tags: { select: { name: true } } },
  });
  return TAGS.flatMap((tag) =>
    tag.transactions.map((id) => {
      const row = rows.find((r) => r.id === id);
      return { tag: tag.name, id, row, todo: !!row && !row.tags.some((t) => t.name === tag.name) };
    }),
  );
}

async function debtorChanges(db) {
  const [debtor, account, rows] = await Promise.all([
    db.debtor.findUnique({ where: { id: DEBTOR.id } }),
    db.savingsAccount.findUnique({ where: { id: DEBTOR.accountId } }),
    db.installment.findMany({
      where: { id: { in: DEBTOR.installments } },
      select: { id: true, description: true, debtorId: true, fundingAccountId: true },
    }),
  ]);
  return DEBTOR.installments.map((id) => {
    const row = rows.find((r) => r.id === id);
    const found = !!row && !!debtor && !!account;
    const taken = !!row?.debtorId && row.debtorId !== DEBTOR.id;
    const done = row?.debtorId === DEBTOR.id && row.fundingAccountId === DEBTOR.accountId;
    return { id, found, taken, name: row?.description ?? id, to: `${debtor?.name} / ${account?.name}`, todo: found && !taken && !done };
  });
}

// to_regclass: before the migration the table doesn't exist.
async function dismissalChanges(db) {
  const [{ exists }] = await db.$queryRaw`SELECT to_regclass('"PeriodicPurchaseDismissal"') IS NOT NULL AS exists`;
  const rows = exists ? await db.periodicPurchaseDismissal.findMany({ select: { key: true } }) : [];
  return DISMISSED.map((key) => ({ key, todo: !rows.some((r) => r.key === key) }));
}

async function allChanges(db) {
  return {
    categories: await categoryChanges(db),
    tags: await tagChanges(db),
    installments: await debtorChanges(db),
    dismissals: await dismissalChanges(db),
  };
}

function state(found, todo) {
  if (!found) return "NOT FOUND, skipped";
  return todo ? "change" : "already done";
}

function report({ categories, tags, installments, dismissals }) {
  console.log("\nCategory blocks");
  for (const c of categories) console.log(`  ${c.name}: ${c.from ?? "none"} -> ${c.block} (${state(c.id, c.todo)})`);
  console.log("\nTags");
  for (const { tag, id, row, todo } of tags) {
    const what = row ? `${row.date.toISOString().slice(0, 10)} ${row.amount} ${row.note ?? ""}` : id;
    console.log(`  #${tag}: ${what} (${state(row, todo)})`);
  }
  console.log("\nInstallment debtors");
  for (const i of installments) {
    console.log(`  ${i.name} -> ${i.to} (${i.taken ? "has another debtor, skipped" : state(i.found, i.todo)})`);
  }
  console.log("\nDismissed periodic purchases");
  for (const d of dismissals) console.log(`  ${d.key} (${state(true, d.todo)})`);
}

/** Everything together: either all of it is written or none. */
async function write(db, { categories, tags, installments, dismissals }) {
  await db.$transaction(
    async (tx) => {
      for (const c of categories.filter((x) => x.todo)) {
        await tx.appCategory.update({ where: { id: c.id }, data: { block: c.block } });
      }
      for (const { name, category } of TAGS) {
        const connect = tags.filter((t) => t.tag === name && t.todo).map((t) => ({ id: t.id }));
        if (connect.length === 0) continue;
        const home = await tx.appCategory.findUnique({ where: { name: category }, select: { id: true } });
        await tx.tag.upsert({
          where: { name },
          update: { transactions: { connect } },
          create: { name, defaultAppCategoryId: home?.id, transactions: { connect } },
        });
      }
      await tx.installment.updateMany({
        where: { id: { in: installments.filter((i) => i.todo).map((i) => i.id) } },
        data: { debtorId: DEBTOR.id, fundingAccountId: DEBTOR.accountId },
      });
      await tx.periodicPurchaseDismissal.createMany({
        data: dismissals.filter((d) => d.todo).map(({ key }) => ({ key })),
      });
    },
    { timeout: 30_000 },
  );
}

async function applyAll(db, url, isLocal) {
  if (!isLocal) backUp(url);
  prisma(url, "migrate", "deploy");
  await write(db, await allChanges(db));

  const after = await allChanges(db);
  report(after);
  if (Object.values(after).flat().some((c) => c.todo)) throw new Error("Some changes are still missing.");
  console.log("\nDone.");
}

async function preview(db, url) {
  try {
    prisma(url, "migrate", "status");
  } catch {
    // `migrate status` exits 1 when migrations are pending; it has printed them.
  }
  report(await allChanges(db));
  console.log("\nPreview only, nothing was written. Run again with --apply.");
}

async function main() {
  const { apply, localDb } = readArgs();
  const url = targetUrl(localDb);
  console.log(`Target: ${localDb ? `local database "${localDb}"` : `PRODUCTION (${url.hostname})`}\n`);
  const db = new PrismaClient({ datasourceUrl: url.href });
  try {
    if (apply) await applyAll(db, url, !!localDb);
    else await preview(db, url);
  } finally {
    await db.$disconnect();
  }
}

main().catch((e) => {
  console.error(e.message);
  process.exitCode = 1;
});
