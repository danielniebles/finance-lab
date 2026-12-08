-- ADR-067: wallets whose balance is day-to-day money (Safe to spend base).
ALTER TABLE "Wallet" ADD COLUMN "isSpending" BOOLEAN NOT NULL DEFAULT false;

-- Backfill: the non-savings daily wallet(s). Investments and other non-savings
-- wallets stay false; adjust in Settings › Wallets.
UPDATE "Wallet" SET "isSpending" = true WHERE "isSavings" = false AND "name" ILIKE '%daily%';
