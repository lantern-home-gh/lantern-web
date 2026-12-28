-- Migration: Drops album_contributor: albums are the Immich albums an admin chose, and the contributor reads the whole library (APP-5).

-- DropForeignKey
ALTER TABLE "album_contributor" DROP CONSTRAINT "album_contributor_album_id_fkey";

-- DropForeignKey
ALTER TABLE "album_contributor" DROP CONSTRAINT "album_contributor_member_id_fkey";

-- DropTable
DROP TABLE "album_contributor";
