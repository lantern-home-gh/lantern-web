-- Migration: Upload links that approve their photos as they arrive, off for every link made before

-- AlterTable
ALTER TABLE "upload_link" ADD COLUMN     "auto_approve" BOOLEAN NOT NULL DEFAULT false;
