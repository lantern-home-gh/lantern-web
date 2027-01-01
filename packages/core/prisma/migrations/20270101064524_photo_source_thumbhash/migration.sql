-- Migration: Immich's hash of a photo's preview, which tells when a replaced file's preview has been made

-- AlterTable
ALTER TABLE "photo" ADD COLUMN     "source_thumbhash" VARCHAR(100);
