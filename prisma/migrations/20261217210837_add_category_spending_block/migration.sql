-- CreateEnum
CREATE TYPE "SpendingBlock" AS ENUM ('FIXED', 'ESSENTIAL', 'FLEXIBLE');

-- AlterTable
ALTER TABLE "AppCategory" ADD COLUMN     "block" "SpendingBlock";

-- Backfill (ADR-082): a category with a bill is Fixed; any other category with
-- a budget item is Flexible. The rest (Income, Investment, Travel…) stays null
-- until chosen in Settings › Categories. Essentials are picked by hand there.
UPDATE "AppCategory" c SET "block" = 'FIXED'
WHERE NOT c."isTransfer" AND EXISTS (SELECT 1 FROM "BudgetItem" b WHERE b."appCategoryId" = c.id AND b."isBill");

UPDATE "AppCategory" c SET "block" = 'FLEXIBLE'
WHERE NOT c."isTransfer" AND c."block" IS NULL AND EXISTS (SELECT 1 FROM "BudgetItem" b WHERE b."appCategoryId" = c.id);
