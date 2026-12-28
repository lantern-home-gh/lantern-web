-- Migration: The Immich server, immich_server, and album.immich_album_id for the albums chosen from it.

-- AlterTable
ALTER TABLE "album" ADD COLUMN     "immich_album_id" UUID;

-- CreateTable
CREATE TABLE "immich_server" (
    "id" UUID NOT NULL,
    "singleton" BOOLEAN NOT NULL DEFAULT true,
    "address" VARCHAR(2048) NOT NULL,
    "api_key_encrypted" TEXT NOT NULL,
    "server_version" VARCHAR(40) NOT NULL,
    "last_synced_at" TIMESTAMPTZ(3),
    "next_sync_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "failures" INTEGER NOT NULL DEFAULT 0,
    "error_code" VARCHAR(40),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "immich_server_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "immich_server_singleton_key" ON "immich_server"("singleton");

-- CreateIndex
CREATE UNIQUE INDEX "album_immich_album_id_key" ON "album"("immich_album_id");
