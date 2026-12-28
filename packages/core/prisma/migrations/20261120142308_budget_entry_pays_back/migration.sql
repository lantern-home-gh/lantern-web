-- Migration: An income's tie to the expense it pays back (BUD-10)

-- AlterTable
ALTER TABLE "budget_entry" ADD COLUMN     "pays_back_id" UUID;

-- CreateIndex
CREATE UNIQUE INDEX "budget_entry_pays_back_id_key" ON "budget_entry"("pays_back_id");

-- AddForeignKey
ALTER TABLE "budget_entry" ADD CONSTRAINT "budget_entry_pays_back_id_fkey" FOREIGN KEY ("pays_back_id") REFERENCES "budget_entry"("id") ON DELETE SET NULL ON UPDATE CASCADE;
