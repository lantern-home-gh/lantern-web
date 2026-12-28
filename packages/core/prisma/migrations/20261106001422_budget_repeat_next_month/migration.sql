-- Migration: Adds budget_repeat.next_month, the month whose copy a repeat adds next, so a deleted copy is never added again.

-- AlterTable
-- NOTE: no API wrote repeats before this, so the table is empty; a row made by hand starts at this month, then the
-- default goes, since every write names the month.
ALTER TABLE "budget_repeat" ADD COLUMN     "next_month" DATE NOT NULL DEFAULT date_trunc('month', now())::date;
ALTER TABLE "budget_repeat" ALTER COLUMN "next_month" DROP DEFAULT;

-- A month is kept as its first day.
ALTER TABLE "budget_repeat" ADD CONSTRAINT "budget_repeat_next_month_first_day" CHECK (EXTRACT(DAY FROM "next_month") = 1);
