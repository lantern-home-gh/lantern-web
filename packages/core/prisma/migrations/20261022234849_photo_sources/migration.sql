-- Migration: Library photos come only from Immich: uploads and email photos become Immich photos with made-up asset ids, albums get made-up Immich ids, and photo loses its uploader, its original's key, and the waiting status.

-- Data, before the enums lose their values (SPEC #660). Uploads and emailed photos, the demo's and any a tester added,
-- can't be told apart, so each becomes an Immich photo with a made-up asset id. No album a real server lists holds it,
-- so it leaves at that server's first sync.
UPDATE "photo" SET "source" = 'immich', "source_ref" = gen_random_uuid()::text WHERE "source" IN ('upload', 'email');

-- A photo still waiting has no files, and nothing is left to render it: it leaves the library as a photo leaving its
-- albums does, and the purge removes it 30 days later.
UPDATE "photo"
SET "status" = 'failed', "error" = 'corrupt', "deleted_at" = COALESCE("deleted_at", CURRENT_TIMESTAMP)
WHERE "status" = 'waiting';

-- Albums made in Lantern get made-up Immich ids, as though chosen from Immich; a real server's first sync unchooses
-- them, since its album list lacks them.
UPDATE "album" SET "immich_album_id" = gen_random_uuid() WHERE "immich_album_id" IS NULL;

-- AlterEnum
BEGIN;
CREATE TYPE "photo_source_new" AS ENUM ('immich', 'recipe');
ALTER TABLE "photo" ALTER COLUMN "source" TYPE "photo_source_new" USING ("source"::text::"photo_source_new");
ALTER TYPE "photo_source" RENAME TO "photo_source_old";
ALTER TYPE "photo_source_new" RENAME TO "photo_source";
DROP TYPE "public"."photo_source_old";
COMMIT;

-- AlterEnum
BEGIN;
CREATE TYPE "photo_status_new" AS ENUM ('ready', 'failed');
ALTER TABLE "public"."photo" ALTER COLUMN "status" DROP DEFAULT;
ALTER TABLE "photo" ALTER COLUMN "status" TYPE "photo_status_new" USING ("status"::text::"photo_status_new");
ALTER TYPE "photo_status" RENAME TO "photo_status_old";
ALTER TYPE "photo_status_new" RENAME TO "photo_status";
DROP TYPE "public"."photo_status_old";
ALTER TABLE "photo" ALTER COLUMN "status" SET DEFAULT 'ready';
COMMIT;

-- DropForeignKey
ALTER TABLE "photo" DROP CONSTRAINT "photo_uploaded_by_member_id_fkey";

-- AlterTable
ALTER TABLE "photo" DROP COLUMN "storage_key",
DROP COLUMN "uploaded_by_member_id";
