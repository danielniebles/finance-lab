-- CreateTable
CREATE TABLE "VaultEarmark" (
    "id" TEXT NOT NULL,
    "vaultEntryId" TEXT NOT NULL,
    "recurringExpenseId" TEXT NOT NULL,
    "amount" DOUBLE PRECISION NOT NULL,

    CONSTRAINT "VaultEarmark_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "VaultEarmark_vaultEntryId_idx" ON "VaultEarmark"("vaultEntryId");

-- CreateIndex
CREATE INDEX "VaultEarmark_recurringExpenseId_idx" ON "VaultEarmark"("recurringExpenseId");

-- AddForeignKey
ALTER TABLE "VaultEarmark" ADD CONSTRAINT "VaultEarmark_vaultEntryId_fkey" FOREIGN KEY ("vaultEntryId") REFERENCES "VaultEntry"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "VaultEarmark" ADD CONSTRAINT "VaultEarmark_recurringExpenseId_fkey" FOREIGN KEY ("recurringExpenseId") REFERENCES "RecurringExpense"("id") ON DELETE CASCADE ON UPDATE CASCADE;
