-- Archiving a vault now takes its costs out of the plan (ADR-093). Same for vaults archived before.
UPDATE "RecurringExpense" SET "active" = false
WHERE "active" AND "fundingVaultId" IN (SELECT "id" FROM "Vault" WHERE "archivedAt" IS NOT NULL);
