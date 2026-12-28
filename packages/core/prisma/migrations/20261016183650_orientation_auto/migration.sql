-- Migration: adds the auto orientation, which follows the screen (DSP-2); the default moves in the next migration, since Postgres can't use a new enum value in the transaction that adds it

-- AlterEnum
ALTER TYPE "orientation" ADD VALUE 'auto';
