-- Migration: adds the todos calendar kind (LST-8); the row comes in the next migration, since Postgres can't use a new enum value in the transaction that adds it

-- AlterEnum
ALTER TYPE "calendar_kind" ADD VALUE 'todos';
