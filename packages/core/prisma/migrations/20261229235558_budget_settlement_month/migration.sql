-- Migration: a repayment between adults can name the month it was for

-- AlterTable
ALTER TABLE "budget_settlement" ADD COLUMN     "month" DATE;

-- Hand-edited: what the schema's comment promises. A month is kept as its first day, as a plan's is. Repayments from
-- before this name none, so they count toward the whole balance.
ALTER TABLE "budget_settlement" ADD CONSTRAINT "budget_settlement_month_check" CHECK ("month" IS NULL OR EXTRACT(DAY FROM "month") = 1);
