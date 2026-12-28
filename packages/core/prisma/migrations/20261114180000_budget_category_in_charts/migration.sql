-- Migration: BUD-6 (#1820): a budget category can be left out of the charts that compare categories, and each
-- household's rent or mortgage starts left out.

-- AlterTable
-- Every category is drawn, as before.
ALTER TABLE "budget_category" ADD COLUMN "in_charts" BOOLEAN NOT NULL DEFAULT true;

-- Data: the spending category made from the "Rent or mortgage" starter is left out, found by its house icon rather
-- than its name, so one a household renamed ("Mortgage", "Miete") is caught too. An archived one is left out as well,
-- in case it's brought back.
UPDATE "budget_category" SET "in_charts" = false WHERE "kind" = 'expense' AND "icon" = 'house';
