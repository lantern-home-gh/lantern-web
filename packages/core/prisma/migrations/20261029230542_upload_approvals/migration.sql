-- Migration: Approved uploads: the upload photo source, the From family album, and each upload's photo

-- AlterEnum
ALTER TYPE "photo_source" ADD VALUE 'upload';

-- AlterTable
ALTER TABLE "album" ADD COLUMN     "is_uploads" BOOLEAN;

-- AlterTable
ALTER TABLE "photo_upload" ADD COLUMN     "photo_id" UUID;

-- CreateIndex
CREATE UNIQUE INDEX "album_is_uploads_key" ON "album"("is_uploads");

-- CreateIndex
CREATE UNIQUE INDEX "photo_upload_photo_id_key" ON "photo_upload"("photo_id");

-- AddForeignKey
ALTER TABLE "photo_upload" ADD CONSTRAINT "photo_upload_photo_id_fkey" FOREIGN KEY ("photo_id") REFERENCES "photo"("id") ON DELETE SET NULL ON UPDATE CASCADE;
