-- Migration: makes auto the default orientation (DSP-2) and moves displays still at the old default, which nobody chose, onto it

-- AlterTable
ALTER TABLE "device" ALTER COLUMN "orientation" SET DEFAULT 'auto';

UPDATE "device" SET "orientation" = 'auto' WHERE "orientation" = 'landscape';
