-- Migration: adds due dates, due times, and notes to list items (LST-8); a due time needs a due date

-- AlterTable
ALTER TABLE "list_item" ADD COLUMN     "due_date" DATE,
ADD COLUMN     "due_time" VARCHAR(5),
ADD COLUMN     "note" VARCHAR(2000);

-- Hand-added: a due time is HH:MM on the wall clock, and needs a due date.
ALTER TABLE "list_item" ADD CONSTRAINT "list_item_due_time_check"
  CHECK ("due_time" IS NULL OR ("due_date" IS NOT NULL AND "due_time" ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'));
