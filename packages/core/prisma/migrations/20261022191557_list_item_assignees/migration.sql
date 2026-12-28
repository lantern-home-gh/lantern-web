-- Migration: a list item can be for several people: list_item_assignee replaces list_item.assignee_id, and every item's one person moves into it (LST-2, LST-8)

-- The join first, so the column's people can move into it before it goes.

-- CreateTable
CREATE TABLE "list_item_assignee" (
    "list_item_id" UUID NOT NULL,
    "member_id" UUID NOT NULL,

    CONSTRAINT "list_item_assignee_pkey" PRIMARY KEY ("list_item_id","member_id")
);

-- CreateIndex
CREATE INDEX "list_item_assignee_member_id_idx" ON "list_item_assignee"("member_id");

-- AddForeignKey
ALTER TABLE "list_item_assignee" ADD CONSTRAINT "list_item_assignee_list_item_id_fkey" FOREIGN KEY ("list_item_id") REFERENCES "list_item"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "list_item_assignee" ADD CONSTRAINT "list_item_assignee_member_id_fkey" FOREIGN KEY ("member_id") REFERENCES "member"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Every item's one person, on every list and deleted items' too (an undo brings an item back with its person), and
-- deactivated members' as well, who keep their history. The column's foreign key means each one is a member.
-- (packages/core/src/lists/assignee-backfill.int.test.ts runs this statement against the old column.)
INSERT INTO "list_item_assignee" ("list_item_id", "member_id")
SELECT "id", "assignee_id" FROM "list_item" WHERE "assignee_id" IS NOT NULL;

-- DropForeignKey
ALTER TABLE "list_item" DROP CONSTRAINT "list_item_assignee_id_fkey";

-- DropIndex
DROP INDEX "list_item_assignee_id_idx";

-- AlterTable
ALTER TABLE "list_item" DROP COLUMN "assignee_id";
