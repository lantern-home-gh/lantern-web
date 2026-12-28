-- Migration: Adds list_item.checked_by_member_id: who checked a to-do (LST-8).

-- AlterTable
ALTER TABLE "list_item" ADD COLUMN     "checked_by_member_id" UUID;

-- AddForeignKey
ALTER TABLE "list_item" ADD CONSTRAINT "list_item_checked_by_member_id_fkey" FOREIGN KEY ("checked_by_member_id") REFERENCES "member"("id") ON DELETE SET NULL ON UPDATE CASCADE;
