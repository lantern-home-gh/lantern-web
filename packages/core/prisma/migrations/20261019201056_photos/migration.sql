-- Migration: Photos (SPEC Section 5), brought forward for recipe photos (MEAL-3): photo, with the photo_source enum

-- CreateEnum
CREATE TYPE "photo_source" AS ENUM ('upload', 'email', 'immich', 'recipe');

-- CreateTable
CREATE TABLE "photo" (
    "id" UUID NOT NULL,
    "storage_key" VARCHAR(200),
    "display_key" VARCHAR(200) NOT NULL,
    "thumb_key" VARCHAR(200) NOT NULL,
    "width" INTEGER NOT NULL,
    "height" INTEGER NOT NULL,
    "taken_at" TIMESTAMPTZ(3),
    "caption" VARCHAR(500),
    "uploaded_by_member_id" UUID,
    "source" "photo_source" NOT NULL,
    "source_ref" VARCHAR(2048),
    "hidden" BOOLEAN NOT NULL DEFAULT false,
    "deleted_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "photo_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "photo_source_deleted_at_idx" ON "photo"("source", "deleted_at");

-- AddForeignKey
ALTER TABLE "photo" ADD CONSTRAINT "photo_uploaded_by_member_id_fkey" FOREIGN KEY ("uploaded_by_member_id") REFERENCES "member"("id") ON DELETE SET NULL ON UPDATE CASCADE;
