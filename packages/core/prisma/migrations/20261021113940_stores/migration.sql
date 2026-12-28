-- Migration: The household's stores, their layouts, and grocery items for one store

-- AlterTable
ALTER TABLE "list_item" ADD COLUMN     "store_id" UUID;

-- CreateTable
CREATE TABLE "store" (
    "id" UUID NOT NULL,
    "name" VARCHAR(100) NOT NULL,
    "sort_order" INTEGER NOT NULL DEFAULT 0,
    "deleted_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "store_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "store_category" (
    "id" UUID NOT NULL,
    "store_id" UUID NOT NULL,
    "category" VARCHAR(32) NOT NULL,
    "sort_order" INTEGER NOT NULL,
    "aisle_label" VARCHAR(40),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "store_category_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "store_category_store_id_category_key" ON "store_category"("store_id", "category");

-- CreateIndex
CREATE INDEX "list_item_store_id_idx" ON "list_item"("store_id");

-- AddForeignKey
ALTER TABLE "list_item" ADD CONSTRAINT "list_item_store_id_fkey" FOREIGN KEY ("store_id") REFERENCES "store"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "store_category" ADD CONSTRAINT "store_category_store_id_fkey" FOREIGN KEY ("store_id") REFERENCES "store"("id") ON DELETE CASCADE ON UPDATE CASCADE;
