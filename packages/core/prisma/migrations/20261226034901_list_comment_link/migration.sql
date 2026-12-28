-- Migration: LST-13: Previews of the links in list comments

-- CreateEnum
CREATE TYPE "link_preview_status" AS ENUM ('waiting', 'ready', 'failed');

-- AlterEnum
ALTER TYPE "photo_source" ADD VALUE 'link';

-- CreateTable
CREATE TABLE "list_comment_link" (
    "id" UUID NOT NULL,
    "comment_id" UUID NOT NULL,
    "position" INTEGER NOT NULL,
    "url" VARCHAR(2048) NOT NULL,
    "status" "link_preview_status" NOT NULL DEFAULT 'waiting',
    "title" VARCHAR(300),
    "description" VARCHAR(500),
    "site_name" VARCHAR(100),
    "photo_id" UUID,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "next_try_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "list_comment_link_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "list_comment_link_status_next_try_at_idx" ON "list_comment_link"("status", "next_try_at");

-- CreateIndex
CREATE INDEX "list_comment_link_photo_id_idx" ON "list_comment_link"("photo_id");

-- CreateIndex
CREATE UNIQUE INDEX "list_comment_link_comment_id_position_key" ON "list_comment_link"("comment_id", "position");

-- AddForeignKey
ALTER TABLE "list_comment_link" ADD CONSTRAINT "list_comment_link_comment_id_fkey" FOREIGN KEY ("comment_id") REFERENCES "list_item_comment"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "list_comment_link" ADD CONSTRAINT "list_comment_link_photo_id_fkey" FOREIGN KEY ("photo_id") REFERENCES "photo"("id") ON DELETE SET NULL ON UPDATE CASCADE;
