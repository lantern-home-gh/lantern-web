-- Migration: LST-13: Comments on list items and to-dos

-- CreateTable
CREATE TABLE "list_item_comment" (
    "id" UUID NOT NULL,
    "list_item_id" UUID NOT NULL,
    "member_id" UUID,
    "text" VARCHAR(2000) NOT NULL,
    "deleted_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "list_item_comment_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "list_item_comment_list_item_id_created_at_idx" ON "list_item_comment"("list_item_id", "created_at");

-- CreateIndex
CREATE INDEX "list_item_comment_member_id_idx" ON "list_item_comment"("member_id");

-- AddForeignKey
ALTER TABLE "list_item_comment" ADD CONSTRAINT "list_item_comment_list_item_id_fkey" FOREIGN KEY ("list_item_id") REFERENCES "list_item"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "list_item_comment" ADD CONSTRAINT "list_item_comment_member_id_fkey" FOREIGN KEY ("member_id") REFERENCES "member"("id") ON DELETE SET NULL ON UPDATE CASCADE;
