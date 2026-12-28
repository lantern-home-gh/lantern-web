-- Migration: Adds when each linked household was last heard from

-- AlterTable
ALTER TABLE "link" ADD COLUMN     "last_contact_at" TIMESTAMPTZ(3);
