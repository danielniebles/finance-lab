-- CreateTable
CREATE TABLE "PeriodicPurchaseDismissal" (
    "key" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PeriodicPurchaseDismissal_pkey" PRIMARY KEY ("key")
);
