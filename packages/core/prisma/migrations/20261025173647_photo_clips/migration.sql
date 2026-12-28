-- Migration: Short videos from Immich (PHO-7): a photo's kind and a clip's length, and the Immich connection's switch and skipped count.

-- CreateEnum
CREATE TYPE "photo_kind" AS ENUM ('image', 'video');

-- AlterTable
ALTER TABLE "immich_server" ADD COLUMN     "skipped_videos" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "videos" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "photo" ADD COLUMN     "duration_ms" INTEGER,
ADD COLUMN     "kind" "photo_kind" NOT NULL DEFAULT 'image';
