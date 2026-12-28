-- Migration: Linked households (LNK-2): calendars shared with a link, and the linked calendars that keep a peer's shared events.

-- AlterEnum
ALTER TYPE "calendar_kind" ADD VALUE 'linked';

-- AlterEnum
ALTER TYPE "event_source" ADD VALUE 'linked';

-- AlterTable
ALTER TABLE "calendar" ADD COLUMN     "link_id" UUID,
ADD COLUMN     "linked_remote_id" UUID;

-- CreateTable
CREATE TABLE "link_share" (
    "id" UUID NOT NULL,
    "link_id" UUID NOT NULL,
    "calendar_id" UUID NOT NULL,
    "last_sent_at" TIMESTAMPTZ(3),
    "next_send_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "failures" INTEGER NOT NULL DEFAULT 0,
    "error_code" VARCHAR(40),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "link_share_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "link_share_link_id_calendar_id_key" ON "link_share"("link_id", "calendar_id");

-- CreateIndex
CREATE UNIQUE INDEX "calendar_link_id_linked_remote_id_key" ON "calendar"("link_id", "linked_remote_id");

-- AddForeignKey
ALTER TABLE "calendar" ADD CONSTRAINT "calendar_link_id_fkey" FOREIGN KEY ("link_id") REFERENCES "link"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "link_share" ADD CONSTRAINT "link_share_link_id_fkey" FOREIGN KEY ("link_id") REFERENCES "link"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "link_share" ADD CONSTRAINT "link_share_calendar_id_fkey" FOREIGN KEY ("calendar_id") REFERENCES "calendar"("id") ON DELETE CASCADE ON UPDATE CASCADE;
