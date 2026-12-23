-- When a planned cost starts asking its vault for money (ADR-092). Null keeps today's behaviour.
ALTER TABLE "RecurringExpense" ADD COLUMN "startsOn" TIMESTAMP(3);
