-- Migration: Receipts: the file an AI import read, kept on the transaction its spending was applied as.

-- AlterTable
ALTER TABLE "budget_entry" ADD COLUMN     "receipt_file" VARCHAR(60);
