-- Migration: Photo uploads: each photo's processing status, failure code, and size on disk; width and height null until processed.

-- CreateEnum
CREATE TYPE "photo_status" AS ENUM ('waiting', 'ready', 'failed');

-- AlterTable
ALTER TABLE "photo" ADD COLUMN     "bytes" INTEGER,
ADD COLUMN     "error" VARCHAR(40),
ADD COLUMN     "status" "photo_status" NOT NULL DEFAULT 'ready',
ALTER COLUMN "width" DROP NOT NULL,
ALTER COLUMN "height" DROP NOT NULL;
