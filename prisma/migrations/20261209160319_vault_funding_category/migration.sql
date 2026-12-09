-- AlterTable
ALTER TABLE "Vault" ADD COLUMN     "fundingCategoryId" TEXT;

-- AddForeignKey
ALTER TABLE "Vault" ADD CONSTRAINT "Vault_fundingCategoryId_fkey" FOREIGN KEY ("fundingCategoryId") REFERENCES "AppCategory"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Backfill (ADR-070): the category most used by the vault's wallet-funded
-- contributions; else the category of its soonest active recurring expense.
UPDATE "Vault" v
SET "fundingCategoryId" = picked."appCategoryId"
FROM (
  SELECT DISTINCT ON (ve."vaultId") ve."vaultId", t."appCategoryId"
  FROM "VaultEntry" ve
  JOIN "Transaction" t ON t."id" = ve."transactionId"
  WHERE t."appCategoryId" IS NOT NULL AND t."isTransfer" = false
  GROUP BY ve."vaultId", t."appCategoryId"
  ORDER BY ve."vaultId", COUNT(*) DESC
) picked
WHERE v."id" = picked."vaultId";

UPDATE "Vault" v
SET "fundingCategoryId" = picked."appCategoryId"
FROM (
  SELECT DISTINCT ON (r."fundingVaultId") r."fundingVaultId", r."appCategoryId"
  FROM "RecurringExpense" r
  WHERE r."active" = true AND r."appCategoryId" IS NOT NULL AND r."fundingVaultId" IS NOT NULL
  ORDER BY r."fundingVaultId", r."nextDueDate" ASC
) picked
WHERE v."id" = picked."fundingVaultId" AND v."fundingCategoryId" IS NULL;
