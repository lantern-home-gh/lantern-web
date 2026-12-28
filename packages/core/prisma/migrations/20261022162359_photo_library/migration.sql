-- Migration: The photo library's order: each photo's sorted_at, when it was taken or else added, indexed with its id for paging.

-- AlterTable
ALTER TABLE "photo" ADD COLUMN     "sorted_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP;

-- Photos from before this column take when they were taken, or else when they were added, as the worker sets it.
UPDATE "photo" SET "sorted_at" = COALESCE("taken_at", "created_at");

-- CreateIndex
CREATE INDEX "photo_sorted_at_id_idx" ON "photo"("sorted_at", "id");
