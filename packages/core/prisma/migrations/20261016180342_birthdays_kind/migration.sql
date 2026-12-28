-- Migration: adds the birthdays calendar kind (MEM-3); the row comes in the next migration, since Postgres can't use a new enum value in the transaction that adds it

-- AlterEnum
ALTER TYPE "calendar_kind" ADD VALUE 'birthdays';
