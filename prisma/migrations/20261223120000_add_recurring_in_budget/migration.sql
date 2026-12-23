-- Costs whose monthly set-aside is in their category's budget (ADR-084). The
-- others are covered by date (ADR-093).
ALTER TABLE "RecurringExpense" ADD COLUMN "inBudget" BOOLEAN NOT NULL DEFAULT false;

UPDATE "RecurringExpense" SET "inBudget" = true
WHERE "fundingVaultId" IN (SELECT "id" FROM "Vault" WHERE "name" = 'Periodic purchases');
