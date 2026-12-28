-- Migration: BUD-8: a receipt the AI reads for a transaction already there names it

-- AlterTable
ALTER TABLE "ai_import" ADD COLUMN     "budget_entry_id" UUID;

-- CreateIndex
CREATE INDEX "ai_import_budget_entry_id_idx" ON "ai_import"("budget_entry_id");

-- AddForeignKey
ALTER TABLE "ai_import" ADD CONSTRAINT "ai_import_budget_entry_id_fkey" FOREIGN KEY ("budget_entry_id") REFERENCES "budget_entry"("id") ON DELETE CASCADE ON UPDATE CASCADE;
