// Pure rules for import-moneylover-history.mjs: parse the exports, classify
// each row, and spot what is already recorded. No DB and no file access.
import { createHash } from "node:crypto";

export const ID_PREFIX = "mlh_";

/** MoneyLover categories the app has never seen, and where they belong. */
export const NEW_MAPPINGS = {
  Music: "Services",
  "Television Bill": "Services",
  Taxi: "Going Out",
  Transportation: "Going Out",
  "Food & Beverage": "Going Out",
  Games: "Gaming",
  Electronics: "Variable Expenses",
  Accessories: "Variable Expenses",
  Shopping: "Variable Expenses",
  Deposit: "Income",
};

const DAY_MS = 86_400_000;

/** RFC 4180 rows: quoted fields may hold commas, quotes and line breaks. */
export function parseCsv(text) {
  const rows = [];
  let row = [];
  let field = "";
  let quoted = false;
  const endField = () => {
    row.push(field);
    field = "";
  };
  const endRow = () => {
    endField();
    if (row.some((f) => f !== "")) rows.push(row);
    row = [];
  };
  const src = text.replace(/^\uFEFF/, "").replaceAll("\r\n", "\n");
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (quoted) {
      if (c !== '"') field += c;
      else if (src[i + 1] === '"') field += src[++i];
      else quoted = false;
    } else if (c === '"') quoted = true;
    else if (c === ",") endField();
    else if (c === "\n") endRow();
    else field += c;
  }
  if (quoted) throw new Error("The CSV ends inside a quoted field.");
  if (field !== "" || row.length > 0) endRow();
  const [header, ...body] = rows;
  return body.map((r) => Object.fromEntries(header.map((h, i) => [h, r[i] ?? ""])));
}

/** "-854098,00" and "-854.098,00" (Spanish) or "-70000". */
export function parseAmount(raw) {
  const s = raw.trim();
  const value = Number(s.includes(",") ? s.replaceAll(".", "").replace(",", ".") : s);
  if (s === "" || !Number.isFinite(value) || value === 0) throw new Error(`Unreadable amount: "${raw}"`);
  return value;
}

/** dd/mm/yyyy, stored at UTC noon of that day (ADR-081). */
export function parseDate(raw) {
  const m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(raw.trim());
  const date = m && new Date(Date.UTC(Number(m[3]), Number(m[2]) - 1, Number(m[1]), 12));
  if (!date || date.getUTCDate() !== Number(m[1]) || date.getUTCMonth() !== Number(m[2]) - 1) {
    throw new Error(`Unreadable date: "${raw}"`);
  }
  return date;
}

/**
 * Export rows. The id comes from the row's content, not from MoneyLover's Id
 * (a line number that changes on every export), so running again finds it.
 */
export function parseExport(text, wallet) {
  const seen = new Map();
  return parseCsv(text).map((r) => {
    if (r.Wallet !== wallet) throw new Error(`Expected only "${wallet}" rows, found "${r.Wallet}".`);
    if (r.Currency !== "COP") throw new Error(`Unexpected currency "${r.Currency}".`);
    const date = parseDate(r.Date);
    const amount = parseAmount(r.Amount);
    const note = r.Note.trim();
    const key = [wallet, date.toISOString(), amount, r.Category, note].join("|");
    const nth = (seen.get(key) ?? 0) + 1;
    seen.set(key, nth);
    const hash = createHash("sha256").update(`${key}|${nth}`).digest("hex").slice(0, 20);
    return {
      id: `${ID_PREFIX}${hash}`,
      externalId: Number(r.Id),
      wallet,
      date,
      amount,
      note,
      mlCategory: r.Category.trim(),
      excluded: r["Exclude from report"].trim() !== "",
    };
  });
}

/** Lowercase, no accents, one space. */
export function plain(text) {
  return text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/\s+/g, " ").trim();
}

const OWN_TRANSFER = /send to|senden an|received from|erhalten von|transferencia desde/;
const FAMILY_LOAN = [
  /\b(tmp|temp) (maria|papa)\b/,
  /\b(cuota|arriendo) maria\b/,
  /credito bancolombia papa/,
  /prestamo|deuda/,
  /remanentes papa/,
];
// Only in Savings: in Debit "Cuota papá" isn't one of the recorded loans.
const SAVINGS_LOAN = [...FAMILY_LOAN, /cuota papa/];

// First match wins. Savings exports file nearly everything as "Withdrawal",
// so the note is the only clue.
const SAVINGS_RULES = [
  ["Credit Cards", /\btc\b|ahorro tarjeta/],
  ["Home Services", /gilma/],
  ["Family", /prima mama|tmp mama/],
  ["Gifts & Donations", /regalo|cumple|flores|fiesta mama|dia del padre|desayuno papa/],
  ["Supermarket", /huevos/],
  ["Pets", /simona|pasto|guarderia/],
  ["Gas", /gasolina/],
  ["Car", /carro|tecno ?mecanica|gocar|aceite/],
  ["Bills & Utilities", /declaracion de renta|escrituras/],
  ["Travel", /viaje|peru|barichara|bra[zs]il|tiquetes|gopro|apto bogota/],
  ["Going Out", /boleta|maiden|therion|comic|powerwolf|a7x|koi|cena|almuerzo|salida|sushi|comida|cafe|due amici|boser/],
  ["Health & Fitness", /protein|creatina|suplemento|probiotico/],
  ["Personal Care", /botox|skin ?care|medipiel|acondicionador/],
  ["Gaming", /dofus|ps plus/],
  ["Home Improvement", /mueble|mesa|homecenter|cosas casa|vivero|sabanas/],
  ["Variable Expenses", /portatil|stream deck|notability|keycap|falou|juguet|toys|funko|polly|leviathan|3d|ropa|reebok|adidas|tennis|converse|briefs|leonisa|arturo calle|punto blanco|camisa|traje|amazon|temu/],
];

const CARD_IN_BILLS = /^t[cv] |cuota (iphone|ipad|lavadora|pc)/;

/**
 * Where a row goes. `category: null` = keep MoneyLover's own mapping.
 * `kind`: transfer and loan rows are moves, never income or spending.
 */
export function classify(row) {
  const note = plain(row.note);
  const savings = row.wallet === "Savings";
  const transfer = { kind: "transfer", category: row.amount > 0 ? "Incoming Transfer" : "Outgoing Transfer" };
  if (row.excluded || OWN_TRANSFER.test(note)) return transfer;
  if ((savings ? SAVINGS_LOAN : FAMILY_LOAN).some((r) => r.test(note))) return { kind: "loan", category: "Loans" };
  if (!savings) {
    const card = row.mlCategory === "Bills & Utilities" && CARD_IN_BILLS.test(note);
    return { kind: "normal", category: card ? "Credit Cards" : null };
  }
  if (row.amount > 0) return { kind: "normal", category: "Income" };
  const rule = SAVINGS_RULES.find(([, pattern]) => pattern.test(note));
  return rule ? { kind: "normal", category: rule[0] } : { kind: "unsorted", category: "Withdrawal" };
}

const utcDay = (date) => Math.floor(date.getTime() / DAY_MS);

/**
 * Splits rows into new ones and ones the app already has: same amount on the
 * same day first, then one day apart. Each stored row absorbs a single one.
 */
export function splitRecorded(rows, stored) {
  const free = new Map();
  const key = (day, amount) => `${day}|${Math.round(amount)}`;
  for (const s of stored) {
    const k = key(utcDay(s.date), s.amount);
    free.set(k, (free.get(k) ?? 0) + 1);
  }
  const take = (row, offset) => {
    const k = key(utcDay(row.date) + offset, row.amount);
    if (!free.get(k)) return false;
    free.set(k, free.get(k) - 1);
    return true;
  };
  const unmatched = rows.filter((r) => !take(r, 0));
  const shifted = unmatched.filter((r) => take(r, -1) || take(r, 1));
  return { fresh: unmatched.filter((r) => !shifted.includes(r)), shifted, recorded: rows.length - unmatched.length };
}

const words = (note) => new Set(plain(note).split(/[^\p{L}\p{N}]+/u).filter((w) => w.length > 3).map((w) => w.slice(0, 5)));

/**
 * A Debit expense that looks like this Savings one. Usually one purchase paid
 * from both wallets (each row is its own part), so it's reported, not skipped.
 */
export function twinInDebit(row, debit) {
  if (row.amount > -50_000) return null;
  const mine = words(row.note);
  const close = debit.filter(
    (d) =>
      d.amount < 0 &&
      Math.abs(utcDay(d.date) - utcDay(row.date)) <= 2 &&
      Math.abs(d.amount - row.amount) <= 0.1 * Math.abs(row.amount) &&
      [...words(d.note)].some((w) => mine.has(w)),
  );
  return close.find((d) => d.amount === row.amount) ?? close[0] ?? null;
}

const quote = (v) => (/[",\n]/.test(v) ? `"${v.replaceAll('"', '""')}"` : v);

export function toCsv(header, rows) {
  return [header, ...rows.map((r) => header.map((h) => String(r[h] ?? "")))].map((r) => r.map(quote).join(",")).join("\n") + "\n";
}
