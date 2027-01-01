-- Migration: the worker's move of uploaded photos into the storage bucket keeps its state, and when it looks at each photo again

-- AlterTable
ALTER TABLE "photo" ADD COLUMN     "move_after" TIMESTAMPTZ(3);

-- AlterTable
ALTER TABLE "photo_upload" ADD COLUMN     "move_after" TIMESTAMPTZ(3);

-- CreateTable
CREATE TABLE "bucket_move" (
    "id" UUID NOT NULL,
    "singleton" BOOLEAN NOT NULL DEFAULT true,
    "failures" INTEGER NOT NULL DEFAULT 0,
    "error_code" VARCHAR(40),
    "next_run_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "bucket_move_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "bucket_move_singleton_key" ON "bucket_move"("singleton");
