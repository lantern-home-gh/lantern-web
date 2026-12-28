-- Migration: Paired displays and pairing codes

-- CreateEnum
CREATE TYPE "orientation" AS ENUM ('landscape', 'portrait');

-- CreateTable
CREATE TABLE "device" (
    "id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "token_hash" TEXT,
    "paired_at" TIMESTAMPTZ(3) NOT NULL,
    "paired_by_member_id" UUID NOT NULL,
    "last_seen_at" TIMESTAMPTZ(3),
    "revoked_at" TIMESTAMPTZ(3),
    "orientation" "orientation" NOT NULL DEFAULT 'landscape',
    "default_view" TEXT NOT NULL DEFAULT 'week',
    "settings" JSONB NOT NULL DEFAULT '{}',
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "device_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "pairing_code" (
    "id" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "client_nonce_hash" TEXT NOT NULL,
    "viewport_width" INTEGER,
    "expires_at" TIMESTAMPTZ(3) NOT NULL,
    "approved_by_member_id" UUID,
    "device_id" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "pairing_code_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "device_token_hash_key" ON "device"("token_hash");

-- CreateIndex
CREATE UNIQUE INDEX "pairing_code_code_key" ON "pairing_code"("code");

-- CreateIndex
CREATE UNIQUE INDEX "pairing_code_device_id_key" ON "pairing_code"("device_id");

-- CreateIndex
CREATE INDEX "pairing_code_expires_at_idx" ON "pairing_code"("expires_at");

-- AddForeignKey
ALTER TABLE "device" ADD CONSTRAINT "device_paired_by_member_id_fkey" FOREIGN KEY ("paired_by_member_id") REFERENCES "member"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pairing_code" ADD CONSTRAINT "pairing_code_approved_by_member_id_fkey" FOREIGN KEY ("approved_by_member_id") REFERENCES "member"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pairing_code" ADD CONSTRAINT "pairing_code_device_id_fkey" FOREIGN KEY ("device_id") REFERENCES "device"("id") ON DELETE CASCADE ON UPDATE CASCADE;
