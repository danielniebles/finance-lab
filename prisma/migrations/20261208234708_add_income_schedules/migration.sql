-- CreateEnum
CREATE TYPE "IncomeKind" AS ENUM ('SALARY', 'PRIMA', 'BONUS', 'OTHER');

-- CreateEnum
CREATE TYPE "IncomeReceiptStatus" AS ENUM ('RECEIVED', 'SKIPPED');

-- CreateTable
CREATE TABLE "IncomeSchedule" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "kind" "IncomeKind" NOT NULL DEFAULT 'OTHER',
    "amount" DOUBLE PRECISION NOT NULL,
    "firstDate" TIMESTAMP(3) NOT NULL,
    "cadenceMonths" INTEGER,
    "walletId" TEXT NOT NULL,
    "endedOn" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "IncomeSchedule_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "IncomeAllocationRule" (
    "id" TEXT NOT NULL,
    "scheduleId" TEXT NOT NULL,
    "vaultId" TEXT,
    "walletId" TEXT,
    "percent" DOUBLE PRECISION NOT NULL,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "IncomeAllocationRule_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "IncomeReceipt" (
    "id" TEXT NOT NULL,
    "scheduleId" TEXT NOT NULL,
    "dueOn" TIMESTAMP(3) NOT NULL,
    "status" "IncomeReceiptStatus" NOT NULL,
    "amount" DOUBLE PRECISION,
    "receivedOn" TIMESTAMP(3),
    "transactionId" TEXT,
    "accountEntryId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "IncomeReceipt_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "IncomeAllocation" (
    "id" TEXT NOT NULL,
    "receiptId" TEXT NOT NULL,
    "amount" DOUBLE PRECISION NOT NULL,
    "vaultEntryId" TEXT,
    "transferPairId" TEXT,

    CONSTRAINT "IncomeAllocation_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "IncomeReceipt_scheduleId_dueOn_key" ON "IncomeReceipt"("scheduleId", "dueOn");

-- CreateIndex
CREATE UNIQUE INDEX "IncomeAllocation_vaultEntryId_key" ON "IncomeAllocation"("vaultEntryId");

-- AddForeignKey
ALTER TABLE "IncomeSchedule" ADD CONSTRAINT "IncomeSchedule_walletId_fkey" FOREIGN KEY ("walletId") REFERENCES "Wallet"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "IncomeAllocationRule" ADD CONSTRAINT "IncomeAllocationRule_scheduleId_fkey" FOREIGN KEY ("scheduleId") REFERENCES "IncomeSchedule"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "IncomeAllocationRule" ADD CONSTRAINT "IncomeAllocationRule_vaultId_fkey" FOREIGN KEY ("vaultId") REFERENCES "Vault"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "IncomeAllocationRule" ADD CONSTRAINT "IncomeAllocationRule_walletId_fkey" FOREIGN KEY ("walletId") REFERENCES "Wallet"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "IncomeReceipt" ADD CONSTRAINT "IncomeReceipt_scheduleId_fkey" FOREIGN KEY ("scheduleId") REFERENCES "IncomeSchedule"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "IncomeAllocation" ADD CONSTRAINT "IncomeAllocation_receiptId_fkey" FOREIGN KEY ("receiptId") REFERENCES "IncomeReceipt"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "IncomeAllocation" ADD CONSTRAINT "IncomeAllocation_vaultEntryId_fkey" FOREIGN KEY ("vaultEntryId") REFERENCES "VaultEntry"("id") ON DELETE SET NULL ON UPDATE CASCADE;
