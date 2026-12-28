-- Migration: Adds photo.source_checksum, the checksum of the file an Immich photo's renditions were made from.

-- AlterTable
ALTER TABLE "photo" ADD COLUMN     "source_checksum" VARCHAR(100);
