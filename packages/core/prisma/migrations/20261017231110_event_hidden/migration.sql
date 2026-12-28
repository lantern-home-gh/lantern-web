-- Migration: Imported events can be hidden from every view (CAL-7): event.hidden.

-- AlterTable
ALTER TABLE "event" ADD COLUMN     "hidden" BOOLEAN NOT NULL DEFAULT false;
