-- Migration: List sync (LST-6): a list mirrored one way into Home Assistant, Grocy, or Mealie, and which remote item each Lantern item is.

-- CreateEnum
CREATE TYPE "list_sync_service" AS ENUM ('home_assistant', 'grocy', 'mealie');

-- CreateTable
CREATE TABLE "list_sync" (
    "id" UUID NOT NULL,
    "list_id" UUID NOT NULL,
    "service" "list_sync_service" NOT NULL,
    "address" VARCHAR(2048) NOT NULL,
    "token_encrypted" TEXT NOT NULL,
    "remote_list_id" VARCHAR(255) NOT NULL,
    "remote_list_name" VARCHAR(255) NOT NULL,
    "last_synced_at" TIMESTAMPTZ(3),
    "next_sync_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "sync_started_at" TIMESTAMPTZ(3),
    "failures" INTEGER NOT NULL DEFAULT 0,
    "error_code" VARCHAR(40),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "list_sync_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "list_sync_item" (
    "sync_id" UUID NOT NULL,
    "item_id" UUID NOT NULL,
    "remote_id" VARCHAR(255) NOT NULL,

    CONSTRAINT "list_sync_item_pkey" PRIMARY KEY ("sync_id","item_id")
);

-- CreateIndex
CREATE INDEX "list_sync_list_id_idx" ON "list_sync"("list_id");

-- CreateIndex
CREATE UNIQUE INDEX "list_sync_service_address_remote_list_id_key" ON "list_sync"("service", "address", "remote_list_id");

-- CreateIndex
CREATE UNIQUE INDEX "list_sync_item_sync_id_remote_id_key" ON "list_sync_item"("sync_id", "remote_id");

-- AddForeignKey
ALTER TABLE "list_sync" ADD CONSTRAINT "list_sync_list_id_fkey" FOREIGN KEY ("list_id") REFERENCES "list"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "list_sync_item" ADD CONSTRAINT "list_sync_item_sync_id_fkey" FOREIGN KEY ("sync_id") REFERENCES "list_sync"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "list_sync_item" ADD CONSTRAINT "list_sync_item_item_id_fkey" FOREIGN KEY ("item_id") REFERENCES "list_item"("id") ON DELETE CASCADE ON UPDATE CASCADE;
