-- Migration: a share that was stopped stays until the other household has been told

-- AlterTable
ALTER TABLE "link_album_share" ADD COLUMN     "stopped_at" TIMESTAMPTZ(3);

-- AlterTable
ALTER TABLE "link_share" ADD COLUMN     "stopped_at" TIMESTAMPTZ(3);
