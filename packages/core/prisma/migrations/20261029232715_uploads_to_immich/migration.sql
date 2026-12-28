-- Migration: Approved uploads into Immich: the uploads album, and each upload's Immich asset

-- AlterTable
ALTER TABLE "immich_server" ADD COLUMN     "uploads_album_id" UUID;

-- AlterTable
ALTER TABLE "photo_upload" ADD COLUMN     "immich_asset_id" VARCHAR(64);

-- CreateIndex
CREATE UNIQUE INDEX "immich_server_uploads_album_id_key" ON "immich_server"("uploads_album_id");

-- AddForeignKey
ALTER TABLE "immich_server" ADD CONSTRAINT "immich_server_uploads_album_id_fkey" FOREIGN KEY ("uploads_album_id") REFERENCES "album"("id") ON DELETE SET NULL ON UPDATE CASCADE;
