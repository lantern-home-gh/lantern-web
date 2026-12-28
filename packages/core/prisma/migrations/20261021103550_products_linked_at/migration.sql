-- Migration: When a household's older rows were given products

-- AlterTable
-- In two steps, so the household that is already here stays null, which is what the worker's one-off backfill of its
-- grocery items, recipe lines, and aisle keywords looks for (#419); a household made from now on is born with
-- products and takes the default.
ALTER TABLE "household" ADD COLUMN     "products_linked_at" TIMESTAMPTZ(3);
ALTER TABLE "household" ALTER COLUMN "products_linked_at" SET DEFAULT CURRENT_TIMESTAMP;
