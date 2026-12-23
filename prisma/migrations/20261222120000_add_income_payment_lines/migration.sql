-- Payment lines in an income split (ADR-092). Additive: existing rules and allocations are unchanged.
ALTER TABLE "IncomeAllocationRule" ADD COLUMN "name" TEXT,
ADD COLUMN "amount" DOUBLE PRECISION,
ADD COLUMN "appCategoryId" TEXT;

ALTER TABLE "IncomeAllocation" ADD COLUMN "transactionId" TEXT;

CREATE UNIQUE INDEX "IncomeAllocation_transactionId_key" ON "IncomeAllocation"("transactionId");

ALTER TABLE "IncomeAllocationRule" ADD CONSTRAINT "IncomeAllocationRule_appCategoryId_fkey" FOREIGN KEY ("appCategoryId") REFERENCES "AppCategory"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "IncomeAllocation" ADD CONSTRAINT "IncomeAllocation_transactionId_fkey" FOREIGN KEY ("transactionId") REFERENCES "Transaction"("id") ON DELETE CASCADE ON UPDATE CASCADE;
