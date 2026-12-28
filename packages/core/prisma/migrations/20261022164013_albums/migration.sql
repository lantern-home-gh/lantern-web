-- Migration: Photo albums: album, and album_photo linking each album to its photos.

-- CreateTable
CREATE TABLE "album" (
    "id" UUID NOT NULL,
    "name" VARCHAR(80) NOT NULL,
    "deleted_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "album_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "album_photo" (
    "album_id" UUID NOT NULL,
    "photo_id" UUID NOT NULL,
    "added_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "album_photo_pkey" PRIMARY KEY ("album_id","photo_id")
);

-- CreateIndex
CREATE INDEX "album_photo_photo_id_idx" ON "album_photo"("photo_id");

-- AddForeignKey
ALTER TABLE "album_photo" ADD CONSTRAINT "album_photo_album_id_fkey" FOREIGN KEY ("album_id") REFERENCES "album"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "album_photo" ADD CONSTRAINT "album_photo_photo_id_fkey" FOREIGN KEY ("photo_id") REFERENCES "photo"("id") ON DELETE CASCADE ON UPDATE CASCADE;
