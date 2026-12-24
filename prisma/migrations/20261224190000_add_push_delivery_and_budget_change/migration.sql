-- CreateTable
CREATE TABLE "PushDelivery" (
    "id" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "service" TEXT NOT NULL,
    "startedAt" TIMESTAMP(3) NOT NULL,
    "durationMs" INTEGER NOT NULL,
    "statusCode" INTEGER,
    "apnsId" TEXT,
    "error" TEXT,

    CONSTRAINT "PushDelivery_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "BudgetChange" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "budgetItemId" TEXT NOT NULL,
    "appCategoryId" TEXT NOT NULL,
    "categoryName" TEXT,
    "itemName" TEXT NOT NULL,
    "oldAmount" DOUBLE PRECISION,
    "newAmount" DOUBLE PRECISION,
    "oldType" "BudgetType",
    "newType" "BudgetType",
    "changedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "BudgetChange_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "PushDelivery_startedAt_idx" ON "PushDelivery"("startedAt");

-- CreateIndex
CREATE INDEX "BudgetChange_appCategoryId_changedAt_idx" ON "BudgetChange"("appCategoryId", "changedAt");

-- CreateIndex
CREATE INDEX "BudgetChange_budgetItemId_changedAt_idx" ON "BudgetChange"("budgetItemId", "changedAt");

-- Every write to a budget leaves its row here, whichever screen or script made it (ADR-096).
CREATE FUNCTION "log_budget_change"() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  item "BudgetItem";
BEGIN
  IF TG_OP = 'DELETE' THEN item := OLD; ELSE item := NEW; END IF;

  INSERT INTO "BudgetChange"
    ("budgetItemId", "appCategoryId", "categoryName", "itemName", "oldAmount", "newAmount", "oldType", "newType", "changedAt")
  VALUES (
    item."id",
    item."appCategoryId",
    (SELECT "name" FROM "AppCategory" WHERE "id" = item."appCategoryId"),
    item."name",
    CASE WHEN TG_OP <> 'INSERT' THEN OLD."amount" END,
    CASE WHEN TG_OP <> 'DELETE' THEN NEW."amount" END,
    CASE WHEN TG_OP <> 'INSERT' THEN OLD."budgetType" END,
    CASE WHEN TG_OP <> 'DELETE' THEN NEW."budgetType" END,
    now() AT TIME ZONE 'UTC'
  );
  RETURN NULL;
END;
$$;

CREATE TRIGGER "BudgetItem_log_change"
AFTER INSERT OR DELETE ON "BudgetItem"
FOR EACH ROW EXECUTE FUNCTION "log_budget_change"();

-- Saving the form without changing the amount or type logs nothing.
CREATE TRIGGER "BudgetItem_log_update"
AFTER UPDATE ON "BudgetItem"
FOR EACH ROW
WHEN (OLD."amount" IS DISTINCT FROM NEW."amount" OR OLD."budgetType" IS DISTINCT FROM NEW."budgetType")
EXECUTE FUNCTION "log_budget_change"();
