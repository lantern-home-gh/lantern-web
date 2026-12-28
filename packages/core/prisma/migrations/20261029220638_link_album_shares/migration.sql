-- Migration: Albums shared between linked households: the shares, the linked album's link, and the photos pushed

-- AlterTable
ALTER TABLE "album" ADD COLUMN     "link_id" UUID,
ADD COLUMN     "linked_remote_id" UUID;

-- CreateTable
CREATE TABLE "link_album_share" (
    "id" UUID NOT NULL,
    "link_id" UUID NOT NULL,
    "album_id" UUID NOT NULL,
    "last_sent_hash" VARCHAR(64),
    "last_sent_at" TIMESTAMPTZ(3),
    "next_send_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "failures" INTEGER NOT NULL DEFAULT 0,
    "error_code" VARCHAR(40),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "link_album_share_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "linked_photo" (
    "id" UUID NOT NULL,
    "album_id" UUID NOT NULL,
    "remote_id" UUID NOT NULL,
    "caption" VARCHAR(500),
    "taken_at" TIMESTAMPTZ(3),
    "width" INTEGER,
    "height" INTEGER,
    "photo_id" UUID,
    "failures" INTEGER NOT NULL DEFAULT 0,
    "next_fetch_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "linked_photo_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "link_album_share_album_id_idx" ON "link_album_share"("album_id");

-- CreateIndex
CREATE UNIQUE INDEX "link_album_share_link_id_album_id_key" ON "link_album_share"("link_id", "album_id");

-- CreateIndex
CREATE UNIQUE INDEX "linked_photo_photo_id_key" ON "linked_photo"("photo_id");

-- CreateIndex
CREATE INDEX "linked_photo_photo_id_next_fetch_at_idx" ON "linked_photo"("photo_id", "next_fetch_at");

-- CreateIndex
CREATE UNIQUE INDEX "linked_photo_album_id_remote_id_key" ON "linked_photo"("album_id", "remote_id");

-- CreateIndex
CREATE UNIQUE INDEX "album_link_id_linked_remote_id_key" ON "album"("link_id", "linked_remote_id");

-- AddForeignKey
ALTER TABLE "album" ADD CONSTRAINT "album_link_id_fkey" FOREIGN KEY ("link_id") REFERENCES "link"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "link_album_share" ADD CONSTRAINT "link_album_share_link_id_fkey" FOREIGN KEY ("link_id") REFERENCES "link"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "link_album_share" ADD CONSTRAINT "link_album_share_album_id_fkey" FOREIGN KEY ("album_id") REFERENCES "album"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "linked_photo" ADD CONSTRAINT "linked_photo_album_id_fkey" FOREIGN KEY ("album_id") REFERENCES "album"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "linked_photo" ADD CONSTRAINT "linked_photo_photo_id_fkey" FOREIGN KEY ("photo_id") REFERENCES "photo"("id") ON DELETE SET NULL ON UPDATE CASCADE;
