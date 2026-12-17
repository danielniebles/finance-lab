-- ADR-081 data fix — NOT run anywhere. Review, then run by hand (local first).
--
-- Before ADR-081 some writes stored a real instant (`new Date()`) instead of a
-- day. One made after 19:00 in Bogotá sits at 00:00–05:00Z the NEXT UTC day,
-- and every reader now takes a stored date's UTC day, so it shows a day late.
-- This moves each such row to UTC noon of its Bogotá day: the stored form
-- server writes use now (`storedDay` in src/lib/financial-period-utils.ts).
--
-- Exactly 00:00:00Z is a date-only value (Advisor/Telegram) on its intended day
-- and is left alone. Local DB (prod copy, 2026-12-17): 11 rows — 9
-- InstallmentPayment.paidAt, 1 Loan.date, 1 VaultEntry.date — none on the 25th,
-- so no row changes financial period; only its shown date moves back a day.
--
-- Usage:  psql "$DATABASE_URL" -f scripts/fix-evening-timestamps.sql
-- Runs as a dry run (ROLLBACK). Change the last line to COMMIT to apply.

BEGIN;

CREATE TEMP VIEW evening_rows AS
SELECT 'Transaction' AS tbl, id, date AS ts FROM "Transaction"
UNION ALL SELECT 'VaultEntry', id, date FROM "VaultEntry"
UNION ALL SELECT 'AccountEntry', id, date FROM "AccountEntry"
UNION ALL SELECT 'Transfer', id, date FROM "Transfer"
UNION ALL SELECT 'Loan', id, date FROM "Loan"
UNION ALL SELECT 'LoanPayment', id, date FROM "LoanPayment"
UNION ALL SELECT 'InstallmentPayment', id, "paidAt" FROM "InstallmentPayment"
UNION ALL SELECT 'Wallet', id, "openingDate" FROM "Wallet";

-- What will change.
SELECT tbl, id, ts AS before,
       ((ts - interval '5 hours')::date + time '12:00') AS after
FROM evening_rows
WHERE ts::time > '00:00' AND ts::time < '05:00'
ORDER BY ts;

-- 00:00–05:00Z, not exactly midnight → noon of the day before (its Bogotá day).
UPDATE "Transaction"        SET date        = (date        - interval '5 hours')::date + time '12:00' WHERE date::time        > '00:00' AND date::time        < '05:00';
UPDATE "VaultEntry"         SET date        = (date        - interval '5 hours')::date + time '12:00' WHERE date::time        > '00:00' AND date::time        < '05:00';
UPDATE "AccountEntry"       SET date        = (date        - interval '5 hours')::date + time '12:00' WHERE date::time        > '00:00' AND date::time        < '05:00';
UPDATE "Transfer"           SET date        = (date        - interval '5 hours')::date + time '12:00' WHERE date::time        > '00:00' AND date::time        < '05:00';
UPDATE "Loan"               SET date        = (date        - interval '5 hours')::date + time '12:00' WHERE date::time        > '00:00' AND date::time        < '05:00';
UPDATE "LoanPayment"        SET date        = (date        - interval '5 hours')::date + time '12:00' WHERE date::time        > '00:00' AND date::time        < '05:00';
UPDATE "InstallmentPayment" SET "paidAt"    = ("paidAt"    - interval '5 hours')::date + time '12:00' WHERE "paidAt"::time    > '00:00' AND "paidAt"::time    < '05:00';
UPDATE "Wallet"             SET "openingDate" = ("openingDate" - interval '5 hours')::date + time '12:00' WHERE "openingDate"::time > '00:00' AND "openingDate"::time < '05:00';

ROLLBACK;
