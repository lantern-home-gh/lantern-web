-- Migration: Upload links for relatives without a login, and the photos they send, waiting for approval

-- CreateEnum
CREATE TYPE "photo_upload_status" AS ENUM ('waiting', 'approved', 'declined');

-- CreateTable
CREATE TABLE "upload_link" (
    "id" UUID NOT NULL,
    "name" VARCHAR(80) NOT NULL,
    "token_hash" VARCHAR(64) NOT NULL,
    "expires_at" TIMESTAMPTZ(3),
    "revoked_at" TIMESTAMPTZ(3),
    "created_by_member_id" UUID,
    "last_used_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "upload_link_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "photo_upload" (
    "id" UUID NOT NULL,
    "link_id" UUID NOT NULL,
    "file" VARCHAR(80) NOT NULL,
    "mime_type" VARCHAR(40) NOT NULL,
    "bytes" INTEGER NOT NULL,
    "note" VARCHAR(500),
    "status" "photo_upload_status" NOT NULL DEFAULT 'waiting',
    "error_code" VARCHAR(40),
    "decided_by_id" UUID,
    "decided_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "photo_upload_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "upload_link_token_hash_key" ON "upload_link"("token_hash");

-- CreateIndex
CREATE INDEX "photo_upload_status_created_at_idx" ON "photo_upload"("status", "created_at");

-- AddForeignKey
ALTER TABLE "photo_upload" ADD CONSTRAINT "photo_upload_link_id_fkey" FOREIGN KEY ("link_id") REFERENCES "upload_link"("id") ON DELETE CASCADE ON UPDATE CASCADE;
